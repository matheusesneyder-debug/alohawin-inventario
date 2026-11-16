# 02 · Modelo de datos y métricas

## 1. Principios del modelo

1. **Eventos de conteo, no una tabla monolítica.** Cada envío firmado es un `inventory_reports` con un `report_type`. El "reporte diario" es la consolidación por `location_id + business_date`.
2. **Cantidades canónicas en unidades.** La app puede capturar cajas o botellas; la base guarda unidades (`numeric`) y conserva la etiqueta de captura en `report_items.unit_label`.
3. **Nada se sobrescribe.** Un reporte sellado es inmutable; las correcciones se hacen con un reporte nuevo o con la anulación controlada (`void`) que deja rastro.
4. **Las métricas se calculan, no se digitan.** Ventas, cobertura y precisión salen de vistas SQL y del servicio de analítica.
5. **Toda alerta es reproducible.** Se guardan las cantidades esperadas/contadas, la severidad, el mensaje enviado y los enlaces a los reportes que la originaron.

## 2. Diagrama entidad-relación

```mermaid
erDiagram
    ROLES ||--o{ USERS : asigna
    LOCATIONS ||--o{ USER_LOCATIONS : permite
    USERS ||--o{ USER_LOCATIONS : trabaja_en
    USERS ||--o{ DEVICE_TOKENS : registra
    USERS ||--o{ REFRESH_TOKENS : posee
    USERS ||--o{ INVENTORY_REPORTS : sella
    LOCATIONS ||--o{ INVENTORY_REPORTS : recibe
    INVENTORY_REPORTS ||--o{ REPORT_ITEMS : contiene
    BEVERAGES ||--o{ REPORT_ITEMS : contada
    CATEGORIES ||--o{ BEVERAGES : clasifica
    SUPPLIERS ||--o{ BEVERAGES : provee
    SUPPLIERS ||--o{ INVENTORY_REPORTS : entrega
    SPECIAL_AUDIT_REQUESTS ||--o| INVENTORY_REPORTS : completa
    INVENTORY_REPORTS ||--o| SHIFT_AUDITS : apertura
    INVENTORY_REPORTS ||--o| SHIFT_AUDITS : cierre_previo
    SHIFT_AUDITS ||--o{ DISCREPANCY_ALERTS : detecta
    BEVERAGES ||--o{ DISCREPANCY_ALERTS : afecta
    DISCREPANCY_ALERTS ||--o{ PUSH_DELIVERIES : notifica
    USERS ||--o{ PUSH_DELIVERIES : recibe
    DEVICE_TOKENS ||--o{ PUSH_DELIVERIES : destino
    DISCREPANCY_ALERTS ||--o{ WHATSAPP_DELIVERIES : envia
    USERS ||--o{ WHATSAPP_DELIVERIES : recibe
    LOCATIONS ||--o{ PURCHASE_SUGGESTIONS : sugiere
    BEVERAGES ||--o{ PURCHASE_SUGGESTIONS : producto
    PURCHASE_SUGGESTIONS ||--o| PURCHASE_ORDERS : convierte
    SUPPLIERS ||--o{ PURCHASE_ORDERS : recibe
    PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_ITEMS : contiene
    BEVERAGES ||--o{ PURCHASE_ORDER_ITEMS : pide
    USERS ||--o{ AUDIT_LOG : actua

    ROLES {
      smallint id PK
      citext code UK
      text label
    }
    USERS {
      uuid id PK
      citext username UK
      text password_hash
      text full_name
      smallint role_id FK
      boolean is_active
    }
    LOCATIONS {
      uuid id PK
      text name
      text timezone
    }
    INVENTORY_REPORTS {
      uuid id PK
      uuid client_uuid UK
      uuid location_id FK
      uuid employee_id FK
      text report_type
      date business_date
      text status
      text content_hash
      text signature
      text prev_hash
    }
    REPORT_ITEMS {
      bigint id PK
      uuid report_id FK
      uuid beverage_id FK
      numeric quantity
      numeric waste_quantity
    }
    BEVERAGES {
      uuid id PK
      citext sku UK
      text name
      uuid supplier_id FK
      int units_per_case
      numeric critical_stock
      int target_cover_days
    }
    SHIFT_AUDITS {
      uuid id PK
      uuid opening_report_id FK
      uuid closing_report_id FK
      numeric expected_total
      numeric difference_total
      text result
    }
    DISCREPANCY_ALERTS {
      uuid id PK
      uuid audit_id FK
      uuid beverage_id FK
      numeric expected_qty
      numeric counted_qty
      numeric difference_qty
      text severity
      text status
    }
    PUSH_DELIVERIES {
      uuid id PK
      uuid alert_id FK
      uuid recipient_id FK
      text dedupe_key UK
      text status
    }
    WHATSAPP_DELIVERIES {
      uuid id PK
      uuid alert_id FK
      uuid recipient_id FK
      text phone_e164
      text dedupe_key UK
      text severity
      text status
      integer attempts
    }
    SPECIAL_AUDIT_REQUESTS {
      uuid id PK
      uuid location_id FK
      uuid requested_by FK
      text status
    }
    PURCHASE_SUGGESTIONS {
      uuid id PK
      uuid location_id FK
      uuid beverage_id FK
      numeric suggested_units
      text status
    }
    PURCHASE_ORDERS {
      uuid id PK
      text order_number UK
      uuid supplier_id FK
      text status
    }
    PURCHASE_ORDER_ITEMS {
      uuid id PK
      uuid order_id FK
      uuid beverage_id FK
      numeric quantity_units
    }
    DISCREPANCY_ALERTS ||--o{ AUDIT_LOG : registra
```

El DDL ejecutable, con todas las columnas, checks, índices, triggers y vistas, está en [`schema/schema.sql`](../schema/schema.sql).

## 3. Diccionario de entidades

### 3.1 Identidad y acceso

| Tabla | Propósito | Campos clave |
|---|---|---|
| `roles` | Catálogo de roles. | `code` (`EMPLOYEE`, `MANAGER`), `label`. |
| `users` | Personas que inician sesión. | `username` único, `password_hash` Argon2id, `role_id`, `phone` E.164, `whatsapp_alerts_enabled`, `is_active`, bloqueo por intentos. |
| `user_locations` | Alcance por sucursal. | `(user_id, location_id)`, `is_default`. El jefe puede tener varias; el empleado una. |
| `refresh_tokens` | Sesiones persistentes. | `token_hash` único, `device_id`, `expires_at`, `revoked_at`. |
| `device_tokens` | Tokens push por dispositivo (canal complementario). | `fcm_token` único, `platform`, `notifications_enabled`, `last_seen_at`. |

**Regla:** el rol no se envía desde el cliente. Se resuelve en el servidor con `users.role_id`.

### 3.2 Catálogo

| Tabla | Propósito | Campos clave |
|---|---|---|
| `locations` | Sucursal / almacén. | `name`, `timezone`, `currency`. |
| `categories` | Agrupación didáctica (cervezas, refrescos, aguas). | `name`, `color_hex`, `icon`. |
| `suppliers` | Proveedores y lead time. | `lead_time_days`, contacto, `min_order_units`. |
| `beverages` | SKU de bebida. | `sku`, `units_per_case`, `critical_stock`, `target_cover_days`, `red_max_cover_days`, `yellow_max_cover_days`, `count_tolerance`, `cost_per_unit`. |

**Conversión:** si el empleado captura 3 cajas de un producto con `units_per_case=12`, se guarda `quantity=36` y `unit_label='caja x12'` para poder reconstruir la captura.

### 3.3 Conteos y reportes

| Tabla | Propósito | Campos clave |
|---|---|---|
| `inventory_reports` | Cabecera de un envío firmado. | `client_uuid` único, `report_type`, `business_date`, `status`, `content_hash`, `signature`, `prev_hash`, `sealed_at`. |
| `report_items` | Cantidad contada por bebida. | `quantity`, `waste_quantity` (solo cierre), `unit_label`, `note`, `evidence_url`. |
| `special_audit_requests` | Solicitud del jefe para auditoría total. | `assigned_to`, `due_at`, `scope` JSONB, `status`, `completed_report_id`. |

`report_type`:

| Valor | Quién | Cuándo | Efecto |
|---|---|---|---|
| `OPENING` | Empleado | Al abrir | Base para comparar el cierre de ayer. |
| `ENTRY` | Empleado | Durante el día | Suma unidades al flujo; puede haber varios por día/proveedor. |
| `CLOSING` | Empleado | Al cerrar | Stock final; alimenta cobertura y ventas estimadas. |
| `SPECIAL_AUDIT` | Empleado asignado | Cuando el jefe lo pide | Inventario completo fuera del flujo diario; no se mezcla con KPIs diarios salvo conciliación explícita. |

`status`:

```text
DRAFT ──▶ SEALED ──▶ VOIDED
  │          │
  └──────────┴──▶ (solo DRAFT se puede borrar)
```

- `DRAFT` existe únicamente dentro de la transacción de sellado; la app no guarda borradores en el servidor.
- `SEALED` es inmutable.
- `VOIDED` conserva todo el contenido y la firma; solo un jefe con motivo puede anularlo y deja de contar en vistas.

### 3.4 Auditoría de cuadres

| Tabla | Propósito | Campos clave |
|---|---|---|
| `shift_audits` | Resultado de comparar una apertura con el cierre anterior. | `opening_report_id` único, `closing_report_id`, `gap_days`, `expected_total`, `counted_total`, `difference_total`, `result`. |
| `discrepancy_alerts` | **Alertas de descuadre** por bebida. | `expected_qty`, `counted_qty`, `difference_qty` generado, `kind`, `severity`, `status`, `message`. |

- `result`: `MATCH`, `MISMATCH`, `NO_BASELINE`.
- `NO_BASELINE`: no hay cierre previo dentro de 7 días; no se inventan diferencias, se notifica una incidencia operativa distinta.
- `kind`: `SHORTAGE` (falta), `SURPLUS` (sobra), `MISSING_COUNT` (no se contó una bebida que existía en el cierre previo).
- `status`: `OPEN`, `ACKNOWLEDGED`, `RESOLVED`, `DISMISSED`.
- `message`: copia del texto enviado, para auditar exactamente qué vio el jefe.

### 3.5 Notificaciones

| Tabla | Propósito | Campos clave |
|---|---|---|
| `notification_outbox` | Cola transaccional de eventos. | `event_type`, `aggregate_id`, `dedupe_key` único, `status`, `available_at`, `attempts`. |
| `push_deliveries` | Entrega push por dispositivo y alerta (complementario). | `dedupe_key` único, `recipient_id`, `device_token_id`, `status`, `fcm_message_id`, `read_at`. |
| `whatsapp_deliveries` | Cola de mensajes WhatsApp por alerta y Jefe. | `dedupe_key` único, `recipient_id`, `phone_e164`, `variables` JSONB, `status`, `attempts`, `next_attempt_at`, `last_error`. |
| `v_notification_inbox` | Vista que unifica push y WhatsApp para el centro in-app. | `channel`, `id`, `recipient_id`, `alert_id`, `body`, `status`, `read_at`. |

El outbox se escribe en la **misma transacción** que el sello o la alerta. El worker lo procesa con `FOR UPDATE SKIP LOCKED`.

**Estados de WhatsApp:** `QUEUED → SENDING → SENT → DELIVERED → READ`, con `FAILED` tras 5 intentos y `SKIPPED` si el canal está apagado. La cola es independiente de FCM.

### 3.6 Asistente de pedidos

| Tabla | Propósito | Campos clave |
|---|---|---|
| `purchase_suggestions` | Sugerencia explicable por bebida. | `current_stock`, `avg_daily_sales`, `days_of_cover`, `suggested_units`, `suggested_cases`, `rationale`, `inputs` JSONB, `status`. |
| `purchase_orders` | Pedido aprobado. | `order_number`, `supplier_id`, `status`, `approved_by`, `expected_delivery`, `total_estimated`. |
| `purchase_order_items` | Detalle del pedido. | `quantity_units`, `quantity_cases`, `unit_cost`. |

`purchase_suggestions.inputs` guarda los números usados (promedio, stock, lead time, cobertura objetivo) para que el jefe pueda abrir "¿Por qué me sugieres esto?" y ver exactamente el cálculo.

### 3.7 Trazabilidad

`audit_log` es append-only: `actor_user_id`, `action`, `entity`, `entity_id`, `details` JSONB, `ip`, `user_agent`, `created_at`. Se escribe en:

- login exitoso/fallido;
- sellado y anulación de reportes;
- generación de alertas;
- acuse y resolución;
- aprobación de pedidos;
- cambios de catálogo y usuarios.

## 4. Invariantes y restricciones

| Invariante | Implementación |
|---|---|
| Un solo `OPENING` sellado por sucursal/día. | Índice único parcial `(location_id, business_date) WHERE report_type='OPENING' AND status='SEALED'`. |
| Un solo `CLOSING` sellado por sucursal/día. | Mismo índice para `CLOSING`. |
| Varias entradas por día permitidas. | Sin restricción única para `ENTRY`. |
| Un reporte no puede existir dos veces. | `client_uuid` único. |
| Un reporte sellado no se modifica. | Trigger `enforce_report_immutability`. |
| Los ítems de un reporte sellado no se alteran. | Trigger `protect_sealed_report_items`. |
| Una bebida no se repite en el mismo reporte. | `UNIQUE(report_id, beverage_id)`. |
| Una apertura se audita una sola vez. | `UNIQUE(opening_report_id)`. |
| Una bebida genera una sola alerta por auditoría. | `UNIQUE(audit_id, beverage_id)`. |
| Un push no se duplica. | `UNIQUE(dedupe_key)`. |
| Un WhatsApp no se duplica por alerta y Jefe. | `UNIQUE(alert_id, recipient_id)` parcial + `UNIQUE(dedupe_key)`. |
| Un Jefe sin opt-in no recibe WhatsApp. | `users.whatsapp_alerts_enabled` y `users.phone` validados al encolar. |
| El teléfono de WhatsApp es E.164. | `CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')`. |
| Una sugerencia abierta por bebida/sucursal. | Índice único parcial `WHERE status='OPEN'`. |
| El log no se edita. | Trigger append-only. |

## 5. Fórmulas y vistas

### 5.1 Ventas estimadas (sin POS)

Para cada `location_id`, `business_date` y `beverage_id`:

```text
ventas_estimadas = apertura + entradas − cierre − mermas
```

- Si falta apertura o cierre, el resultado es `NULL` (no se inventa una venta).
- Si el resultado es negativo, se marca como anomalía de conteo; no se usa para el pronóstico.
- La UI lo llama "ventas estimadas" y muestra un enlace "¿Cómo lo calculamos?".

Vista: `v_daily_beverage_flow`.

### 5.2 Comparación con el mismo día de la semana anterior

```text
variación_pct = (ventas_hoy − ventas_hace_7_días) / ventas_hace_7_días × 100
```

- Si no hay base: "Es la primera vez que tenemos un jueves para comparar".
- Si la base es 0: "El jueves pasado no tuvimos ventas registradas de esta bebida".
- Redondeo a entero para el texto principal; el valor exacto queda en `metadata`.

Vista: `v_sales_comparison`.

### 5.3 Cobertura de stock

```text
promedio_diario = promedio de ventas estimadas en los últimos 14 días con reporte
días_de_cobertura = stock_actual / promedio_diario
```

- `stock_actual` = última cantidad de cierre sellada.
- Se ignoran días sin reporte (no se cuentan como cero).
- Se excluyen ventas negativas del promedio.
- Si no hay historial: estado `NO_DATA`, nunca verde por defecto.

Vista: `v_beverage_sales_stats`, `v_current_stock`, `v_stock_status`.

### 5.4 Pedido sugerido

```text
objetivo_unidades = promedio_diario × (cobertura_objetivo + lead_time_proveedor)
faltante = objetivo_unidades − stock_actual − pedidos_en_camino
cajas_sugeridas = max(0, ceil(faltante / unidades_por_caja))
```

- `cobertura_objetivo` por defecto 7 días; configurable por bebida.
- `pedidos_en_camino` = órdenes `APPROVED`/`SENT` no recibidas.
- Si `días_de_cobertura ≤ umbral_rojo` o `stock ≤ critical_stock`, la tarjeta se prioriza.
- El texto explica el cálculo con números redondeados; el JSONB `inputs` conserva los exactos.
- Fase 2: stock de seguridad estadístico (`z × σ × √lead_time`) y estacionalidad por día de semana.

### 5.5 Precisión del empleado

Por cada comparación apertura/cierre:

```text
precisión = 100 × max(0, 1 − unidades_de_diferencia / unidades_esperadas)
```

Agregado a 30 días:

```text
precisión_30d = 100 × max(0, 1 − Σ|diferencias| / Σ unidades_esperadas)
```

- Se atribuye la diferencia tanto al empleado que cerró como al que abrió, porque el sistema no puede saber en cuál de los dos conteos ocurrió el error. La UI lo explica y evita señalar culpables.
- `incidencias` = número de alertas de descuadre en las que participó.
- Etiquetas: `≥95% Excelente`, `85–94.9% Bueno`, `70–84.9% Requiere revisión`, `<70% Requiere acompañamiento`.
- Para empleados sin comparaciones: "Aún no hay suficientes datos" (no 0%).

Vista: `v_employee_shift_accuracy`.

### 5.6 Semáforo de stock

| Estado | Regla por defecto | Color | Copia |
|---|---|---|---|
| `RED` | cobertura ≤ 3 días o stock ≤ `critical_stock` | Rojo | "Se puede agotar esta semana" |
| `YELLOW` | cobertura ≤ 7 días | Ámbar | "Conviene pedir pronto" |
| `GREEN` | cobertura > 7 días | Verde | "Bien abastecido" |
| `NO_DATA` | sin ventas históricas | Gris | "Aún no hay historial" |

Los umbrales se pueden ajustar por bebida (`red_max_cover_days`, `yellow_max_cover_days`).

## 6. Índices y rendimiento

| Índice | Consulta que acelera |
|---|---|
| `(location_id, business_date, report_type)` en `inventory_reports` | Cargar el día, buscar cierres previos. |
| `(location_id, status, sealed_at DESC)` | Último reporte sellado / cadena de hashes. |
| `(report_id)` en `report_items` | Detalle del reporte. |
| `(beverage_id, business_date)` vía vistas | Historial por bebida. |
| `(status, severity, created_at)` en `discrepancy_alerts` | Bandeja de alertas. |
| `(status, available_at)` en `notification_outbox` | Polling del worker. |
| `(recipient_id, read_at)` en `push_deliveries` | Centro de notificaciones. |
| `(status, next_attempt_at) WHERE status='QUEUED'` en `whatsapp_deliveries` | Polling del worker de WhatsApp. |
| `(recipient_id, created_at DESC)` en `whatsapp_deliveries` | Historial por Jefe. |
| `(alert_id, recipient_id)` en `whatsapp_deliveries` | Deduplicación de envíos. |
| `(location_id, status)` en `purchase_suggestions` | Tarjetas de pedido. |
| `(user_id) WHERE is_active` en `device_tokens` | Envío a jefes. |

Con el volumen esperado (decenas de miles de filas al año) no hace falta particionar. Si se supera 10 M de `report_items`, particionar por rango de `business_date` o archivar por año.

## 7. Retención y privacidad

- Reportes y alertas: 5 años (configurable) por trazabilidad.
- `audit_log`: 2 años.
- `push_deliveries`: 12 meses; luego agregados.
- `whatsapp_deliveries`: 12 meses; conservar el estado y las fechas para auditoría, sin el contenido sensible.
- Tokens FCM: se desactivan al cerrar sesión o al fallar; se purgan a los 90 días.
- Fotos: 2 años o hasta resolver la disputa; URL firmada con expiración.
- Datos personales: solo nombre, usuario y teléfono. No se guardan documentos ni biometría.
- WhatsApp: el teléfono se usa solo para alertas operativas; el Jefe puede desactivar `whatsapp_alerts_enabled`.
- Borrado: anonimizar `users.full_name` y `username`, conservar `employee_id` en reportes por integridad (referencia seudónima).

## 8. Migraciones y despliegue de esquema

- Migraciones versionadas (`drizzle-kit` o `node-pg-migrate`): `0001_init.sql`, `0002_views.sql`, etc.
- El DDL de [`schema/schema.sql`](../schema/schema.sql) es la línea base para una instalación nueva.
- Las vistas se recrean con `CREATE OR REPLACE VIEW`; los triggers y funciones se versionan en migraciones.
- Nunca se elimina una columna de un reporte firmado: se agrega una nueva y se mantiene compatibilidad de verificación.
- En producción: migración en ventana de mantenimiento, backup automático y prueba de restauración mensual.

## 9. Mapeo con las entidades solicitadas

| Solicitado | Implementación |
|---|---|
| **Usuarios** | `users` + `user_locations` + `refresh_tokens` + `device_tokens`. |
| **Notificaciones** | `notification_outbox` + `whatsapp_deliveries` + `push_deliveries` + `v_notification_inbox`. |
| **Roles** | `roles` con `EMPLOYEE` y `MANAGER`; RBAC en API y alcance por sucursal. |
| **Bebidas** | `beverages` + `categories` + `suppliers`. |
| **ReportesDiarios** | `inventory_reports` (tipos `OPENING`, `ENTRY`, `CLOSING`, `SPECIAL_AUDIT`) + `report_items`; consolidado por `location_id + business_date`. |
| **AlertasDescuadre** | `shift_audits` (cabecera) + `discrepancy_alerts` (una por bebida) + `whatsapp_deliveries`. |
