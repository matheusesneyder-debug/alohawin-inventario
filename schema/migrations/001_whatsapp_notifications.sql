-- ============================================================================
-- AlohaWin · Migración 001
-- Canal WhatsApp para alertas críticas + soporte de Web Push (PWA)
--
-- Se puede aplicar sobre una base creada con schema/schema.sql (versión
-- anterior). Es idempotente: usar siempre `npm run migrate` antes de arrancar
-- la API.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Preferencias del usuario
-- ----------------------------------------------------------------------------

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS whatsapp_alerts_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in_at timestamptz;

COMMENT ON COLUMN users.whatsapp_alerts_enabled IS
  'El usuario acepta recibir alertas críticas por WhatsApp en users.phone.';

COMMENT ON COLUMN users.phone IS
  'Teléfono en formato E.164 (ej. +5215512345678). Obligatorio para alertas WhatsApp.';

-- ----------------------------------------------------------------------------
-- 2. Web Push desde la PWA instalada
-- ----------------------------------------------------------------------------

ALTER TABLE device_tokens
  DROP CONSTRAINT IF EXISTS device_tokens_platform_check;

ALTER TABLE device_tokens
  ADD CONSTRAINT device_tokens_platform_check
  CHECK (platform IN ('android', 'ios', 'web'));

-- ----------------------------------------------------------------------------
-- 3. Entregas por WhatsApp
--
-- Es una cola independiente de FCM: si Meta falla o el token expira, el
-- mensaje se reintenta sin afectar las notificaciones push. La deduplicación
-- garantiza un solo mensaje por alerta y destinatario.
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS whatsapp_deliveries (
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

CREATE INDEX IF NOT EXISTS idx_whatsapp_pending
  ON whatsapp_deliveries(status, next_attempt_at)
  WHERE status = 'QUEUED';

CREATE INDEX IF NOT EXISTS idx_whatsapp_recipient
  ON whatsapp_deliveries(recipient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_audit
  ON whatsapp_deliveries(audit_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_alert_recipient
  ON whatsapp_deliveries(alert_id, recipient_id)
  WHERE alert_id IS NOT NULL;

COMMENT ON TABLE whatsapp_deliveries IS
  'Outbox de mensajes WhatsApp Cloud API. Una fila = un intento de entrega por alerta/destinatario.';

-- ----------------------------------------------------------------------------
-- 4. Bandeja unificada (push + WhatsApp) para el centro de notificaciones
-- ----------------------------------------------------------------------------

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

COMMIT;
