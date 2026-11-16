-- ============================================================================
-- AlohaWin Inventario · Esquema PostgreSQL 16
-- Línea base para una instalación nueva.
--
-- Convenciones:
--   · Cantidades canónicas en unidades (numeric).
--   · Fechas de negocio en la zona horaria de la sucursal (las calcula la API).
--   · Reportes sellados inmutables; anulación controlada con rastro.
--   · Outbox transaccional para notificaciones push.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- ============================================================================
-- 1. Identidad y acceso
-- ============================================================================

CREATE TABLE roles (
  id        smallserial PRIMARY KEY,
  code      citext NOT NULL UNIQUE,
  label     text NOT NULL
);

INSERT INTO roles (code, label) VALUES
  ('EMPLOYEE', 'Empleado'),
  ('MANAGER',  'Jefe de inventario')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE locations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  timezone   text NOT NULL DEFAULT 'America/Mexico_City',
  currency   text NOT NULL DEFAULT 'MXN' CHECK (char_length(currency) = 3),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT locations_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT locations_timezone_not_blank CHECK (btrim(timezone) <> '')
);

CREATE TABLE users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username              citext NOT NULL UNIQUE,
  password_hash         text NOT NULL,
  full_name             text NOT NULL,
  role_id               smallint NOT NULL REFERENCES roles(id),
  phone                 text, -- E.164 para alertas por WhatsApp
  whatsapp_alerts_enabled boolean NOT NULL DEFAULT true,
  whatsapp_opt_in_at    timestamptz,
  is_active             boolean NOT NULL DEFAULT true,
  must_change_password  boolean NOT NULL DEFAULT false,
  failed_login_attempts integer NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  locked_until          timestamptz,
  last_login_at         timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_username_format CHECK (username::text ~ '^[a-z0-9._-]{3,32}$'),
  CONSTRAINT users_full_name_not_blank CHECK (btrim(full_name) <> '')
);

CREATE INDEX idx_users_role_active ON users(role_id) WHERE is_active;

-- El jefe puede supervisar varias sucursales; el empleado una.
CREATE TABLE user_locations (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  is_default  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, location_id)
);

CREATE UNIQUE INDEX uq_user_default_location
  ON user_locations(user_id)
  WHERE is_default;

CREATE INDEX idx_user_locations_location ON user_locations(location_id);

CREATE TABLE refresh_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  device_id    text NOT NULL,
  user_agent   text,
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  last_used_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_refresh_tokens_user_active
  ON refresh_tokens(user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX idx_refresh_tokens_expiry
  ON refresh_tokens(expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE device_tokens (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fcm_token             text NOT NULL UNIQUE,
  platform              text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  device_id             text NOT NULL,
  app_version           text,
  notifications_enabled boolean NOT NULL DEFAULT true,
  is_active             boolean NOT NULL DEFAULT true,
  last_seen_at          timestamptz NOT NULL DEFAULT now(),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_device_tokens_user_active
  ON device_tokens(user_id)
  WHERE is_active AND notifications_enabled;

-- ============================================================================
-- 2. Catálogo
-- ============================================================================

CREATE TABLE categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL UNIQUE,
  color_hex  text NOT NULL DEFAULT '#2453D4'
             CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  icon       text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE suppliers (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text NOT NULL,
  contact_name     text,
  phone            text,
  email            text,
  lead_time_days   integer NOT NULL DEFAULT 2 CHECK (lead_time_days BETWEEN 0 AND 60),
  min_order_units  numeric(14,3) NOT NULL DEFAULT 0 CHECK (min_order_units >= 0),
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT suppliers_name_not_blank CHECK (btrim(name) <> '')
);

CREATE TABLE beverages (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku                    citext NOT NULL UNIQUE,
  name                   text NOT NULL,
  category_id            uuid REFERENCES categories(id) ON DELETE SET NULL,
  supplier_id            uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  unit_label             text NOT NULL DEFAULT 'botella',
  units_per_case         integer NOT NULL DEFAULT 1 CHECK (units_per_case > 0),
  critical_stock         numeric(14,3) NOT NULL DEFAULT 0 CHECK (critical_stock >= 0),
  target_cover_days      integer NOT NULL DEFAULT 7 CHECK (target_cover_days BETWEEN 1 AND 60),
  red_max_cover_days     integer NOT NULL DEFAULT 3 CHECK (red_max_cover_days >= 0),
  yellow_max_cover_days  integer NOT NULL DEFAULT 7 CHECK (yellow_max_cover_days >= 0),
  count_tolerance        numeric(14,3) NOT NULL DEFAULT 0 CHECK (count_tolerance >= 0),
  cost_per_unit          numeric(14,2) CHECK (cost_per_unit IS NULL OR cost_per_unit >= 0),
  image_url              text,
  is_active              boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT beverages_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT beverages_cover_order CHECK (red_max_cover_days <= yellow_max_cover_days)
);

CREATE INDEX idx_beverages_active ON beverages(is_active);
CREATE INDEX idx_beverages_category ON beverages(category_id);
CREATE INDEX idx_beverages_supplier ON beverages(supplier_id);

-- ============================================================================
-- 3. Auditorías especiales solicitadas por el jefe
-- ============================================================================

CREATE TABLE special_audit_requests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id         uuid NOT NULL REFERENCES locations(id),
  requested_by        uuid NOT NULL REFERENCES users(id),
  assigned_to         uuid REFERENCES users(id),
  due_at              timestamptz,
  scope               jsonb NOT NULL DEFAULT '{"mode":"ALL"}'::jsonb
                      CHECK (jsonb_typeof(scope) = 'object'),
  instructions        text,
  status              text NOT NULL DEFAULT 'PENDING'
                      CHECK (status IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  completed_report_id uuid, -- FK se agrega después de crear inventory_reports
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_requests_pending
  ON special_audit_requests(location_id, status, due_at);

-- ============================================================================
-- 4. Reportes de inventario y sus ítems
-- ============================================================================

CREATE TABLE inventory_reports (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_uuid      uuid NOT NULL UNIQUE,
  location_id      uuid NOT NULL REFERENCES locations(id),
  employee_id      uuid NOT NULL REFERENCES users(id),
  report_type      text NOT NULL
                   CHECK (report_type IN ('OPENING', 'ENTRY', 'CLOSING', 'SPECIAL_AUDIT')),
  business_date    date NOT NULL,
  status           text NOT NULL DEFAULT 'DRAFT'
                   CHECK (status IN ('DRAFT', 'SEALED', 'VOIDED')),
  audit_request_id uuid REFERENCES special_audit_requests(id),
  supplier_id      uuid REFERENCES suppliers(id),
  invoice_ref      text,
  notes            text,
  device_id        text,
  app_version      text,
  sealed_at        timestamptz,
  content_hash     text,
  prev_hash        text,
  signature        text,
  signature_alg    text NOT NULL DEFAULT 'Ed25519',
  signing_key_id   text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT reports_supplier_only_entry
    CHECK (supplier_id IS NULL OR report_type = 'ENTRY'),
  CONSTRAINT reports_invoice_only_entry
    CHECK (invoice_ref IS NULL OR report_type = 'ENTRY'),
  CONSTRAINT reports_audit_request_only_special
    CHECK (audit_request_id IS NULL OR report_type = 'SPECIAL_AUDIT'),
  CONSTRAINT reports_special_requires_request
    CHECK (report_type <> 'SPECIAL_AUDIT' OR audit_request_id IS NOT NULL),
  CONSTRAINT reports_sealed_fields
    CHECK (
      status <> 'SEALED' OR (
        sealed_at IS NOT NULL
        AND content_hash IS NOT NULL
        AND signature IS NOT NULL
        AND signing_key_id IS NOT NULL
      )
    )
);

ALTER TABLE special_audit_requests
  ADD CONSTRAINT fk_audit_request_completed_report
  FOREIGN KEY (completed_report_id) REFERENCES inventory_reports(id) ON DELETE SET NULL;

CREATE INDEX idx_reports_location_date_type
  ON inventory_reports(location_id, business_date DESC, report_type);

CREATE INDEX idx_reports_location_status_sealed
  ON inventory_reports(location_id, status, sealed_at DESC);

CREATE INDEX idx_reports_employee_date
  ON inventory_reports(employee_id, business_date DESC);

-- Un solo conteo de apertura y uno de cierre sellados por sucursal/día.
CREATE UNIQUE INDEX uq_reports_opening_closing_per_day
  ON inventory_reports(location_id, business_date, report_type)
  WHERE report_type IN ('OPENING', 'CLOSING') AND status = 'SEALED';

-- Una sola auditoría especial completada por solicitud.
CREATE UNIQUE INDEX uq_reports_special_per_request
  ON inventory_reports(audit_request_id)
  WHERE report_type = 'SPECIAL_AUDIT' AND status = 'SEALED' AND audit_request_id IS NOT NULL;

CREATE TABLE report_items (
  id            bigserial PRIMARY KEY,
  report_id     uuid NOT NULL REFERENCES inventory_reports(id) ON DELETE CASCADE,
  beverage_id   uuid NOT NULL REFERENCES beverages(id),
  quantity      numeric(14,3) NOT NULL CHECK (quantity >= 0),
  waste_quantity numeric(14,3) NOT NULL DEFAULT 0 CHECK (waste_quantity >= 0),
  unit_label    text,
  note          text,
  evidence_url  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_items_unique_beverage UNIQUE (report_id, beverage_id)
);

CREATE INDEX idx_report_items_report ON report_items(report_id);
CREATE INDEX idx_report_items_beverage ON report_items(beverage_id);

-- ============================================================================
-- 5. Auditoría de cuadres y alertas
-- ============================================================================

CREATE TABLE shift_audits (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id        uuid NOT NULL REFERENCES locations(id),
  business_date      date NOT NULL,
  opening_report_id  uuid NOT NULL UNIQUE REFERENCES inventory_reports(id),
  closing_report_id  uuid REFERENCES inventory_reports(id),
  gap_days           integer NOT NULL DEFAULT 1 CHECK (gap_days >= 0),
  expected_total     numeric(14,3) NOT NULL DEFAULT 0 CHECK (expected_total >= 0),
  counted_total      numeric(14,3) NOT NULL DEFAULT 0 CHECK (counted_total >= 0),
  difference_total   numeric(14,3) NOT NULL DEFAULT 0,
  result             text NOT NULL
                     CHECK (result IN ('MATCH', 'MISMATCH', 'NO_BASELINE')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shift_audits_distinct_reports
    CHECK (closing_report_id IS NULL OR closing_report_id <> opening_report_id)
);

CREATE INDEX idx_shift_audits_location_date
  ON shift_audits(location_id, business_date DESC);

CREATE TABLE discrepancy_alerts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_id         uuid NOT NULL REFERENCES shift_audits(id) ON DELETE CASCADE,
  beverage_id      uuid NOT NULL REFERENCES beverages(id),
  expected_qty     numeric(14,3) NOT NULL CHECK (expected_qty >= 0),
  counted_qty      numeric(14,3) NOT NULL CHECK (counted_qty >= 0),
  difference_qty   numeric(14,3) GENERATED ALWAYS AS (counted_qty - expected_qty) STORED,
  kind             text NOT NULL
                   CHECK (kind IN ('SHORTAGE', 'SURPLUS', 'MISSING_COUNT')),
  severity         text NOT NULL
                   CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status           text NOT NULL DEFAULT 'OPEN'
                   CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'DISMISSED')),
  message          text NOT NULL,
  resolution_note  text,
  acknowledged_by  uuid REFERENCES users(id),
  acknowledged_at  timestamptz,
  resolved_by      uuid REFERENCES users(id),
  resolved_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT discrepancy_alerts_unique_beverage UNIQUE (audit_id, beverage_id)
);

CREATE INDEX idx_alerts_status_severity
  ON discrepancy_alerts(status, severity, created_at DESC);

CREATE INDEX idx_alerts_audit ON discrepancy_alerts(audit_id);
CREATE INDEX idx_alerts_beverage ON discrepancy_alerts(beverage_id);

-- ============================================================================
-- 6. Pedidos sugeridos
-- ============================================================================

CREATE TABLE purchase_orders (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number      text NOT NULL UNIQUE,
  location_id       uuid NOT NULL REFERENCES locations(id),
  supplier_id       uuid NOT NULL REFERENCES suppliers(id),
  status            text NOT NULL DEFAULT 'APPROVED'
                    CHECK (status IN ('APPROVED', 'SENT', 'RECEIVED', 'CANCELLED')),
  created_by        uuid NOT NULL REFERENCES users(id),
  approved_by       uuid REFERENCES users(id),
  approved_at       timestamptz,
  expected_delivery date,
  total_estimated   numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_estimated >= 0),
  currency          text NOT NULL DEFAULT 'MXN' CHECK (char_length(currency) = 3),
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_orders_location_status ON purchase_orders(location_id, status, created_at DESC);

CREATE TABLE purchase_order_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  beverage_id     uuid NOT NULL REFERENCES beverages(id),
  quantity_units  numeric(14,3) NOT NULL CHECK (quantity_units > 0),
  quantity_cases  numeric(14,3) NOT NULL CHECK (quantity_cases > 0),
  unit_cost       numeric(14,2) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_order_items_unique_beverage UNIQUE (order_id, beverage_id)
);

CREATE INDEX idx_order_items_order ON purchase_order_items(order_id);

CREATE TABLE purchase_suggestions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id       uuid NOT NULL REFERENCES locations(id),
  beverage_id       uuid NOT NULL REFERENCES beverages(id),
  generated_for     date NOT NULL DEFAULT CURRENT_DATE,
  current_stock     numeric(14,3) NOT NULL CHECK (current_stock >= 0),
  avg_daily_sales   numeric(14,3) NOT NULL CHECK (avg_daily_sales >= 0),
  days_of_cover     numeric(10,1),
  lead_time_days    integer NOT NULL CHECK (lead_time_days >= 0),
  target_cover_days integer NOT NULL CHECK (target_cover_days >= 1),
  suggested_units   numeric(14,3) NOT NULL CHECK (suggested_units >= 0),
  units_per_case    integer NOT NULL CHECK (units_per_case > 0),
  suggested_cases   integer NOT NULL CHECK (suggested_cases >= 0),
  rationale         text NOT NULL,
  inputs            jsonb NOT NULL DEFAULT '{}'::jsonb
                    CHECK (jsonb_typeof(inputs) = 'object'),
  status            text NOT NULL DEFAULT 'OPEN'
                    CHECK (status IN ('OPEN', 'APPROVED', 'DISMISSED', 'EXPIRED')),
  order_id          uuid REFERENCES purchase_orders(id),
  expires_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_open_suggestion_per_beverage
  ON purchase_suggestions(location_id, beverage_id)
  WHERE status = 'OPEN';

CREATE INDEX idx_suggestions_location_status
  ON purchase_suggestions(location_id, status, days_of_cover);

-- ============================================================================
-- 7. Outbox y notificaciones
-- ============================================================================

CREATE TABLE notification_outbox (
  id            bigserial PRIMARY KEY,
  event_type    text NOT NULL,
  aggregate_id  uuid,
  dedupe_key    text NOT NULL UNIQUE,
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb
                CHECK (jsonb_typeof(payload) = 'object'),
  status        text NOT NULL DEFAULT 'PENDING'
                CHECK (status IN ('PENDING', 'PROCESSING', 'DONE', 'FAILED')),
  attempts      integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at  timestamptz NOT NULL DEFAULT now(),
  locked_at     timestamptz,
  last_error    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz
);

CREATE INDEX idx_outbox_pending
  ON notification_outbox(status, available_at)
  WHERE status = 'PENDING';

CREATE TABLE push_deliveries (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_id         uuid REFERENCES shift_audits(id) ON DELETE CASCADE,
  alert_id         uuid REFERENCES discrepancy_alerts(id) ON DELETE CASCADE,
  recipient_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_token_id  uuid REFERENCES device_tokens(id) ON DELETE SET NULL,
  dedupe_key       text NOT NULL UNIQUE,
  title            text NOT NULL,
  body             text NOT NULL,
  deep_link        text,
  severity         text NOT NULL
                   CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status           text NOT NULL DEFAULT 'QUEUED'
                   CHECK (status IN ('QUEUED', 'SENT', 'FAILED', 'SKIPPED')),
  attempts         integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  fcm_message_id   text,
  last_error       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  sent_at          timestamptz,
  read_at          timestamptz,
  CONSTRAINT push_deliveries_has_context
    CHECK (alert_id IS NOT NULL OR audit_id IS NOT NULL)
);

CREATE INDEX idx_push_recipient_unread
  ON push_deliveries(recipient_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX idx_push_audit ON push_deliveries(audit_id);

-- Cola de WhatsApp Cloud API. Independiente de FCM para que un fallo de Meta
-- no bloquee las notificaciones push (y viceversa).
CREATE TABLE whatsapp_deliveries (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_id            uuid REFERENCES shift_audits(id) ON DELETE CASCADE,
  alert_id            uuid REFERENCES discrepancy_alerts(id) ON DELETE CASCADE,
  recipient_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_e164          text NOT NULL,
  dedupe_key          text NOT NULL UNIQUE,
  template_name       text NOT NULL,
  template_language   text NOT NULL DEFAULT 'es_MX',
  variables           jsonb NOT NULL DEFAULT '[]'::jsonb
                      CHECK (jsonb_typeof(variables) = 'array'),
  severity            text NOT NULL
                      CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status              text NOT NULL DEFAULT 'QUEUED'
                      CHECK (status IN ('QUEUED', 'SENDING', 'SENT', 'DELIVERED',
                                        'READ', 'FAILED', 'SKIPPED')),
  attempts            integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at     timestamptz NOT NULL DEFAULT now(),
  locked_at           timestamptz,
  provider            text NOT NULL DEFAULT 'meta',
  provider_message_id text,
  error_code          text,
  last_error          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  sent_at             timestamptz,
  delivered_at        timestamptz,
  read_at             timestamptz,
  CONSTRAINT whatsapp_deliveries_has_context
    CHECK (alert_id IS NOT NULL OR audit_id IS NOT NULL),
  CONSTRAINT whatsapp_deliveries_phone_format
    CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);

CREATE INDEX idx_whatsapp_pending
  ON whatsapp_deliveries(status, next_attempt_at)
  WHERE status = 'QUEUED';

CREATE INDEX idx_whatsapp_recipient
  ON whatsapp_deliveries(recipient_id, created_at DESC);

CREATE INDEX idx_whatsapp_audit ON whatsapp_deliveries(audit_id);

CREATE UNIQUE INDEX uq_whatsapp_alert_recipient
  ON whatsapp_deliveries(alert_id, recipient_id)
  WHERE alert_id IS NOT NULL;

-- ============================================================================
-- 8. Bitácora append-only
-- ============================================================================

CREATE TABLE audit_log (
  id            bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id),
  action        text NOT NULL,
  entity        text NOT NULL,
  entity_id     text,
  details       jsonb NOT NULL DEFAULT '{}'::jsonb
                CHECK (jsonb_typeof(details) = 'object'),
  ip            inet,
  user_agent    text,
  request_id    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_log_entity ON audit_log(entity, entity_id, created_at DESC);
CREATE INDEX idx_audit_log_actor ON audit_log(actor_user_id, created_at DESC);
CREATE INDEX idx_audit_log_created ON audit_log(created_at DESC);

-- ============================================================================
-- 9. Funciones y triggers
-- ============================================================================

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_locations_updated_at
  BEFORE UPDATE ON locations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON suppliers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_beverages_updated_at
  BEFORE UPDATE ON beverages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_audit_requests_updated_at
  BEFORE UPDATE ON special_audit_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_reports_updated_at
  BEFORE UPDATE ON inventory_reports
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_alerts_updated_at
  BEFORE UPDATE ON discrepancy_alerts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON purchase_orders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_suggestions_updated_at
  BEFORE UPDATE ON purchase_suggestions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_device_tokens_updated_at
  BEFORE UPDATE ON device_tokens
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Inmutabilidad de reportes sellados.
-- Permite únicamente SEALED -> VOIDED, con variable de sesión y sin tocar
-- el contenido firmado. La API registra el motivo en audit_log.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION enforce_report_immutability() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('SEALED', 'VOIDED') THEN
      RAISE EXCEPTION 'No se puede eliminar un reporte % (id=%)', OLD.status, OLD.id
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'VOIDED' THEN
    RAISE EXCEPTION 'Un reporte anulado es inmutable (id=%)', OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  IF OLD.status = 'SEALED' THEN
    IF NEW.status = 'VOIDED'
       AND current_setting('app.allow_void', true) = 'on'
       AND (to_jsonb(NEW) - 'status' - 'updated_at')
           = (to_jsonb(OLD) - 'status' - 'updated_at')
    THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'El reporte sellado es inmutable (id=%)', OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_reports_immutable
  BEFORE UPDATE OR DELETE ON inventory_reports
  FOR EACH ROW EXECUTE FUNCTION enforce_report_immutability();

CREATE OR REPLACE FUNCTION protect_sealed_report_items() RETURNS trigger AS $$
DECLARE
  v_report_id uuid;
  v_status    text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_report_id := OLD.report_id;
  ELSE
    v_report_id := NEW.report_id;
  END IF;

  SELECT status INTO v_status
  FROM inventory_reports
  WHERE id = v_report_id;

  IF v_status IN ('SEALED', 'VOIDED') THEN
    RAISE EXCEPTION 'No se pueden modificar ítems de un reporte % (id=%)', v_status, v_report_id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_report_items_protect
  BEFORE INSERT OR UPDATE OR DELETE ON report_items
  FOR EACH ROW EXECUTE FUNCTION protect_sealed_report_items();

-- ----------------------------------------------------------------------------
-- Outbox: el sello de un reporte encola el evento en la MISMA transacción.
-- El trigger nunca hace HTTP; solo escribe en la tabla.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION enqueue_report_sealed_outbox() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'SEALED' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'SEALED' THEN
      INSERT INTO notification_outbox (event_type, aggregate_id, dedupe_key, payload)
      VALUES (
        'REPORT_SEALED',
        NEW.id,
        'REPORT_SEALED:' || NEW.id::text,
        jsonb_build_object(
          'reportId', NEW.id,
          'type', NEW.report_type,
          'locationId', NEW.location_id,
          'businessDate', NEW.business_date
        )
      )
      ON CONFLICT (dedupe_key) DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_report_sealed_outbox
  AFTER INSERT OR UPDATE ON inventory_reports
  FOR EACH ROW EXECUTE FUNCTION enqueue_report_sealed_outbox();

-- ----------------------------------------------------------------------------
-- Bitácora append-only.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION enforce_audit_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log es append-only (operación %)', TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_log_append_only
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION enforce_audit_log_append_only();

-- ============================================================================
-- 10. Vistas de analítica
-- ============================================================================

-- Flujo diario por bebida. La "venta" es una estimación porque no hay POS.
CREATE OR REPLACE VIEW v_daily_beverage_flow AS
WITH sealed AS (
  SELECT id, location_id, business_date, report_type
  FROM inventory_reports
  WHERE status = 'SEALED'
),
opening AS (
  SELECT s.location_id, s.business_date, ri.beverage_id, ri.quantity
  FROM sealed s
  JOIN report_items ri ON ri.report_id = s.id
  WHERE s.report_type = 'OPENING'
),
entries AS (
  SELECT s.location_id, s.business_date, ri.beverage_id, SUM(ri.quantity) AS qty
  FROM sealed s
  JOIN report_items ri ON ri.report_id = s.id
  WHERE s.report_type = 'ENTRY'
  GROUP BY s.location_id, s.business_date, ri.beverage_id
),
closing AS (
  SELECT s.location_id, s.business_date, ri.beverage_id,
         ri.quantity, ri.waste_quantity
  FROM sealed s
  JOIN report_items ri ON ri.report_id = s.id
  WHERE s.report_type = 'CLOSING'
),
keys AS (
  SELECT location_id, business_date, beverage_id FROM opening
  UNION
  SELECT location_id, business_date, beverage_id FROM entries
  UNION
  SELECT location_id, business_date, beverage_id FROM closing
)
SELECT
  k.location_id,
  k.business_date,
  k.beverage_id,
  o.quantity                         AS opening_qty,
  COALESCE(e.qty, 0)                 AS entries_qty,
  c.quantity                         AS closing_qty,
  COALESCE(c.waste_quantity, 0)      AS waste_qty,
  CASE
    WHEN o.quantity IS NOT NULL AND c.quantity IS NOT NULL
    THEN o.quantity + COALESCE(e.qty, 0) - c.quantity - COALESCE(c.waste_quantity, 0)
    ELSE NULL
  END                                AS estimated_sold_qty
FROM keys k
LEFT JOIN opening o
  ON o.location_id = k.location_id
 AND o.business_date = k.business_date
 AND o.beverage_id = k.beverage_id
LEFT JOIN entries e
  ON e.location_id = k.location_id
 AND e.business_date = k.business_date
 AND e.beverage_id = k.beverage_id
LEFT JOIN closing c
  ON c.location_id = k.location_id
 AND c.business_date = k.business_date
 AND c.beverage_id = k.beverage_id;

-- Comparación contra el mismo día de la semana anterior.
CREATE OR REPLACE VIEW v_sales_comparison AS
SELECT
  cur.location_id,
  cur.business_date,
  cur.beverage_id,
  cur.opening_qty,
  cur.entries_qty,
  cur.closing_qty,
  cur.waste_qty,
  cur.estimated_sold_qty,
  prev.estimated_sold_qty AS previous_week_qty,
  CASE
    WHEN cur.estimated_sold_qty IS NOT NULL AND prev.estimated_sold_qty IS NOT NULL
    THEN cur.estimated_sold_qty - prev.estimated_sold_qty
    ELSE NULL
  END AS delta_qty,
  CASE
    WHEN cur.estimated_sold_qty IS NOT NULL
     AND prev.estimated_sold_qty IS NOT NULL
     AND prev.estimated_sold_qty <> 0
    THEN ROUND(
      ((cur.estimated_sold_qty - prev.estimated_sold_qty) / prev.estimated_sold_qty) * 100,
      1
    )
    ELSE NULL
  END AS delta_pct
FROM v_daily_beverage_flow cur
LEFT JOIN v_daily_beverage_flow prev
  ON prev.location_id = cur.location_id
 AND prev.beverage_id = cur.beverage_id
 AND prev.business_date = cur.business_date - 7;

-- Último stock conocido por bebida/sucursal (último cierre sellado).
CREATE OR REPLACE VIEW v_current_stock AS
SELECT DISTINCT ON (r.location_id, ri.beverage_id)
  r.location_id,
  ri.beverage_id,
  ri.quantity   AS stock_qty,
  r.business_date,
  r.sealed_at
FROM inventory_reports r
JOIN report_items ri ON ri.report_id = r.id
WHERE r.report_type = 'CLOSING'
  AND r.status = 'SEALED'
ORDER BY r.location_id, ri.beverage_id, r.business_date DESC, r.sealed_at DESC;

-- Promedio móvil de ventas (últimos 14 días con reporte, sin negativos).
CREATE OR REPLACE VIEW v_beverage_sales_stats AS
WITH ranked AS (
  SELECT
    location_id,
    beverage_id,
    business_date,
    estimated_sold_qty,
    ROW_NUMBER() OVER (
      PARTITION BY location_id, beverage_id
      ORDER BY business_date DESC
    ) AS rn
  FROM v_daily_beverage_flow
  WHERE estimated_sold_qty IS NOT NULL
    AND estimated_sold_qty >= 0
)
SELECT
  location_id,
  beverage_id,
  AVG(estimated_sold_qty) FILTER (WHERE rn <= 7)  AS avg_7,
  AVG(estimated_sold_qty) FILTER (WHERE rn <= 14) AS avg_14,
  COUNT(*) FILTER (WHERE rn <= 14)                AS days_14,
  STDDEV_SAMP(estimated_sold_qty) FILTER (WHERE rn <= 14) AS stddev_14
FROM ranked
WHERE rn <= 14
GROUP BY location_id, beverage_id;

-- Semáforo de stock con umbrales por bebida.
CREATE OR REPLACE VIEW v_stock_status AS
SELECT
  l.id                                AS location_id,
  b.id                                AS beverage_id,
  b.sku,
  b.name,
  b.category_id,
  b.supplier_id,
  b.units_per_case,
  b.cost_per_unit,
  s.stock_qty,
  st.avg_14,
  CASE
    WHEN s.stock_qty IS NOT NULL AND st.avg_14 > 0
    THEN ROUND(s.stock_qty / st.avg_14, 1)
    ELSE NULL
  END                                 AS days_of_cover,
  CASE
    WHEN s.stock_qty IS NULL THEN 'NO_DATA'
    WHEN s.stock_qty <= b.critical_stock THEN 'RED'
    WHEN st.avg_14 IS NULL OR st.avg_14 <= 0 THEN 'NO_DATA'
    WHEN s.stock_qty / st.avg_14 <= b.red_max_cover_days THEN 'RED'
    WHEN s.stock_qty / st.avg_14 <= b.yellow_max_cover_days THEN 'YELLOW'
    ELSE 'GREEN'
  END                                 AS status
FROM beverages b
CROSS JOIN locations l
LEFT JOIN v_current_stock s
  ON s.location_id = l.id AND s.beverage_id = b.id
LEFT JOIN v_beverage_sales_stats st
  ON st.location_id = l.id AND st.beverage_id = b.id
WHERE b.is_active
  AND l.is_active;

-- Precisión de los últimos 30 días por empleado.
-- La diferencia se atribuye a quien abrió y a quien cerró: el sistema no
-- puede saber en cuál de los dos conteos ocurrió el error.
CREATE OR REPLACE VIEW v_employee_shift_accuracy AS
WITH base AS (
  SELECT
    sa.id                         AS audit_id,
    sa.business_date,
    op.employee_id                AS opening_employee_id,
    cl.employee_id                AS closing_employee_id,
    sa.expected_total,
    ABS(sa.difference_total)      AS discrepancy_units,
    (SELECT COUNT(*) FROM discrepancy_alerts da WHERE da.audit_id = sa.id) AS incidents
  FROM shift_audits sa
  JOIN inventory_reports op ON op.id = sa.opening_report_id
  JOIN inventory_reports cl ON cl.id = sa.closing_report_id
  WHERE sa.result <> 'NO_BASELINE'
    AND sa.business_date >= CURRENT_DATE - 30
),
impacts AS (
  SELECT audit_id, opening_employee_id AS employee_id,
         expected_total, discrepancy_units, incidents
  FROM base
  UNION
  SELECT audit_id, closing_employee_id AS employee_id,
         expected_total, discrepancy_units, incidents
  FROM base
)
SELECT
  u.id                                       AS employee_id,
  u.full_name,
  COALESCE(SUM(i.expected_total), 0)         AS expected_units,
  COALESCE(SUM(i.discrepancy_units), 0)      AS discrepancy_units,
  COALESCE(SUM(i.incidents), 0)              AS incidents_30d,
  COUNT(i.audit_id)                          AS audits_compared,
  CASE
    WHEN COALESCE(SUM(i.expected_total), 0) > 0
    THEN ROUND(
      100 * GREATEST(
        0,
        1 - SUM(i.discrepancy_units) / SUM(i.expected_total)
      ),
      1
    )
    ELSE NULL
  END                                        AS accuracy_pct
FROM users u
JOIN roles r ON r.id = u.role_id AND r.code = 'EMPLOYEE'
LEFT JOIN impacts i ON i.employee_id = u.id
GROUP BY u.id, u.full_name;

-- Bandeja de alertas enriquecida para la API.
CREATE OR REPLACE VIEW v_alert_inbox AS
SELECT
  da.id,
  da.audit_id,
  sa.location_id,
  l.name            AS location_name,
  sa.business_date,
  da.beverage_id,
  b.name            AS beverage_name,
  b.sku,
  da.expected_qty,
  da.counted_qty,
  da.difference_qty,
  da.kind,
  da.severity,
  da.status,
  da.message,
  da.created_at,
  da.resolved_at
FROM discrepancy_alerts da
JOIN shift_audits sa ON sa.id = da.audit_id
JOIN locations l ON l.id = sa.location_id
JOIN beverages b ON b.id = da.beverage_id;

-- Bandeja unificada de notificaciones (push + WhatsApp) para la API.
CREATE OR REPLACE VIEW v_notification_inbox AS
SELECT
  'PUSH'::text              AS channel,
  pd.id,
  pd.recipient_id,
  pd.alert_id,
  pd.audit_id,
  pd.title,
  pd.body,
  pd.deep_link,
  pd.severity,
  pd.status,
  pd.created_at,
  pd.read_at
FROM push_deliveries pd
UNION ALL
SELECT
  'WHATSAPP'::text          AS channel,
  wd.id,
  wd.recipient_id,
  wd.alert_id,
  wd.audit_id,
  'Alerta de inventario'::text AS title,
  COALESCE(wd.variables ->> 1, 'Revisa el panel de AlohaWin.') AS body,
  '/index.html?screen=alerts' AS deep_link,
  wd.severity,
  wd.status,
  wd.created_at,
  wd.read_at
FROM whatsapp_deliveries wd;

-- ============================================================================
-- 11. Datos de ejemplo (catálogo)
-- ============================================================================

INSERT INTO locations (id, name, timezone, currency) VALUES
  ('00000000-0000-0000-0000-000000000001', 'Almacén Centro', 'America/Mexico_City', 'MXN')
ON CONFLICT (id) DO NOTHING;

INSERT INTO categories (id, name, color_hex) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Refrescos', '#2453D4'),
  ('10000000-0000-0000-0000-000000000002', 'Cervezas',  '#9A6100'),
  ('10000000-0000-0000-0000-000000000003', 'Aguas',     '#157A52'),
  ('10000000-0000-0000-0000-000000000004', 'Jugos',     '#B4232F')
ON CONFLICT (id) DO NOTHING;

INSERT INTO suppliers (id, name, lead_time_days, contact_name, phone) VALUES
  ('20000000-0000-0000-0000-000000000001', 'Bebidas del Norte', 2, 'Laura Ruiz', '555-0101'),
  ('20000000-0000-0000-0000-000000000002', 'Distribuidora Central', 3, 'Mario Díaz', '555-0102')
ON CONFLICT (id) DO NOTHING;

INSERT INTO beverages
  (id, sku, name, category_id, supplier_id, unit_label, units_per_case,
   critical_stock, target_cover_days, red_max_cover_days, yellow_max_cover_days,
   count_tolerance, cost_per_unit)
VALUES
  ('30000000-0000-0000-0000-000000000001', 'COCA-600', 'Coca-Cola 600 ml',
   '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
   'botella', 12, 24, 7, 3, 7, 0, 15.00),
  ('30000000-0000-0000-0000-000000000002', 'CLUB-355', 'Cerveza Club 355 ml',
   '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002',
   'botella', 24, 24, 7, 3, 7, 0, 18.00),
  ('30000000-0000-0000-0000-000000000003', 'CORONA-355', 'Cerveza Corona 355 ml',
   '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002',
   'botella', 24, 24, 7, 3, 7, 0, 19.00),
  ('30000000-0000-0000-0000-000000000004', 'AGUA-1L', 'Agua Mineral 1 L',
   '10000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001',
   'botella', 12, 12, 7, 3, 7, 1, 9.00),
  ('30000000-0000-0000-0000-000000000005', 'SPRITE-600', 'Sprite 600 ml',
   '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
   'botella', 12, 18, 7, 3, 7, 0, 14.00),
  ('30000000-0000-0000-0000-000000000006', 'JUGO-1L', 'Jugo de Naranja 1 L',
   '10000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000002',
   'botella', 12, 12, 7, 3, 7, 0, 22.00)
ON CONFLICT (id) DO NOTHING;

COMMIT;
