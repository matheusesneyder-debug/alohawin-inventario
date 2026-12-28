# 04 · Auditoría de cuadres y notificaciones

> **Nota de implementación (v1.2.0):** este documento describe el canal **automático** de alertas con WhatsApp Cloud API (Meta), que hoy queda en **standby / dry-run** y requiere credenciales para enviar de verdad. El flujo operativo actual de reportes usa **WhatsApp directo** desde la PWA: el empleado o gerente abre `https://wa.me/<número del gerente>?text=<reporte>` y confirma el envío en WhatsApp; no depende de Meta Cloud API ni de `whatsapp_deliveries`. Las alertas de descuadre sí se crean en la bandeja in-app de la PWA. Ver [`docs/07-pwa-instalacion.md`](07-pwa-instalacion.md).

## 1. Objetivo

Detectar, en segundos, que el **inventario de apertura de hoy** no coincide con el **cierre de ayer** y avisar al jefe por **WhatsApp**, incluso si la PWA está cerrada o el teléfono bloqueado.

Canales, en orden de prioridad:

1. **WhatsApp Cloud API** (canal crítico): entrega un mensaje de negocio aunque la app esté cerrada. Es el canal principal para `HIGH` y `CRITICAL`.
2. **Bandeja in-app**: todas las alertas quedan en la PWA, se hayan enviado o no por WhatsApp.
3. **Web Push / FCM**: complemento para la futura app móvil. No es requisito para que el dueño reciba la alerta.



Regla base:

```text
esperado = cantidad contada en el cierre de ayer
contado  = cantidad contada en la apertura de hoy
diferencia = contado − esperado
```

- `diferencia < 0` → **faltan** unidades.
- `diferencia > 0` → **sobran** unidades.
- Si `|diferencia| ≤ tolerancia` → no hay alerta.

## 2. Secuencia completa

```mermaid
sequenceDiagram
    autonumber
    actor E as Empleado
    participant App as App/web
    participant API as API
    participant DB as PostgreSQL
    participant W as Worker de auditoría
    participant WA as WhatsApp Cloud API
    participant J as Jefe (iPhone)

    E->>App: Cuenta apertura y pulsa "Enviar al jefe"
    App->>API: POST /reports/seal (Idempotency-Key)
    API->>DB: BEGIN · bloquear sucursal · validar · firmar
    API->>DB: INSERT report DRAFT + items
    API->>DB: UPDATE report SEALED + hash + firma
    DB-->>DB: Trigger encola REPORT_SEALED
    API-->>App: 200 report sellado
    W->>DB: Toma outbox (SKIP LOCKED)
    W->>DB: Busca cierre anterior · compara por bebida
    W->>DB: INSERT shift_audit + discrepancy_alerts + ALERTS_CREATED
    W->>DB: INSERT whatsapp_deliveries (una por alerta y Jefe)
    W->>WA: Envía plantilla aprobada (5 variables)
    WA-->>J: WhatsApp (app cerrada / teléfono bloqueado)
    J->>App: Abre la app y toca la alerta
    App->>API: GET /alerts/:id
    J->>API: Pedir reconteo / marcar revisada
```

La PWA no necesita estar abierta ni instalada para que llegue el WhatsApp. Si el envío por WhatsApp falla, la alerta sigue visible en la bandeja in-app y el worker reintenta con backoff.

## 3. Algoritmo de comparación

### 3.1 Entradas

- Reporte de apertura recién sellado (`OPENING`).
- Último reporte de cierre sellado de la misma sucursal con `business_date < apertura.business_date`.
  - Ideal: exactamente el día anterior.
  - Si no existe: buscar hasta 7 días atrás y marcar `gap_days`.
  - Si no hay ninguno: `NO_BASELINE`, no se generan diferencias por bebida.

### 3.2 Comparación por bebida

Se construye la unión de bebidas del cierre y de la apertura:

| Caso | Resultado |
|---|---|
| Ambos existen y `|dif| ≤ tolerance` | Sin alerta. |
| Ambos existen y `dif < 0` | `SHORTAGE` (faltan). |
| Ambos existen y `dif > 0` | `SURPLUS` (sobran). |
| Existe en cierre, falta en apertura | `MISSING_COUNT`; se asume `contado = 0` pero el mensaje dice "No se contó". |
| Existe en apertura, no en cierre | Se ignora para descuadre (bebida nueva o no estaba antes); se registra en log. |
| Bebida inactiva | Se ignora. |

**Tolerancia:** `beverages.count_tolerance` (por defecto 0). Para botellas de alto valor puede ser 0; para unidades sueltas de bajo costo, 1. Se configura por SKU y se explica al jefe.

### 3.3 Severidad

```text
pct = |diferencia| / max(esperado, 1)

CRITICAL  si pct > 10%  o |diferencia| ≥ 24
HIGH      si pct > 5%   o |diferencia| ≥ 12
MEDIUM    si pct > 2%   o |diferencia| ≥ 4
LOW       en otro caso
```

Ejemplo del requisito: ayer 40, hoy 35 → `|−5| / 40 = 12,5%` → **CRITICAL**.

La severidad se puede ajustar con configuración por bebida/sucursal. Un `MISSING_COUNT` se eleva como mínimo a `HIGH` porque el dato es incompleto.

### 3.4 Resultado de la auditoría

- `MATCH`: no hay diferencias fuera de tolerancia.
- `MISMATCH`: al menos una alerta.
- `NO_BASELINE`: no hay cierre previo; se crea una incidencia operativa (`BASELINE_MISSING`) y se notifica al jefe con un mensaje distinto, sin inventar un descuadre.

### 3.5 Idempotencia y concurrencia

- `shift_audits.opening_report_id` es único. Si el worker se reintenta, devuelve la auditoría existente.
- `discrepancy_alerts` tiene `UNIQUE(audit_id, beverage_id)`.
- El worker reclama el outbox con `SELECT … FOR UPDATE SKIP LOCKED`.
- Si el cierre se sella **después** de la apertura (flujo fuera de orden), el evento `REPORT_SEALED` del cierre busca aperturas del día siguiente que aún no tengan auditoría y las procesa.
- Si se anula un reporte, las alertas asociadas se marcan `DISMISSED` con motivo `REPORT_VOIDED`; no se borran.

## 4. Del descuadre al mensaje

### 4.1 Plantillas en español

| Caso | Plantilla |
|---|---|
| Falta una bebida | `Faltan {n} unidades de {bebida} entre el cierre de ayer y la apertura de hoy.` |
| Sobra | `Sobran {n} unidades de {bebida} entre el cierre de ayer y la apertura de hoy.` |
| No se contó | `No se contó {bebida} en la apertura. Ayer cerramos con {esperado} unidades.` |
| Varias bebidas | `Faltan {n} de {bebida principal} y {m} bebidas más. Toca para revisar.` |
| Cierre lejano | `Faltan {n} unidades de {bebida}. Comparamos con el último cierre disponible, de hace {gap} días.` |
| Sin base | `No hay cierre de ayer para comparar la apertura de hoy. Revisa si faltó registrar el cierre.` |

Reglas:

- Singular/plural correcto: `1 unidad`, `2 unidades`.
- Nombres de bebida tal como los ve el jefe, sin SKU.
- Si el jefe tiene varias sucursales, incluir la sucursal solo cuando no es la principal: `Almacén Norte · Faltan…`.
- El cuerpo no supera 180 caracteres; si hay muchas bebidas, se agrupa.
- El mensaje se guarda en `discrepancy_alerts.message` para que la alerta in-app, el WhatsApp y el push digan lo mismo. Ese texto es la variable `{{3}}` de la plantilla de WhatsApp.

### 4.2 Título, payload y plantilla de WhatsApp

Para Web Push / FCM, el payload de referencia es:

```json
{
  "title": "¡Alerta de descuadre!",
  "body": "Faltan 5 unidades de Cerveza Club entre el cierre de ayer y la apertura de hoy.",
  "data": {
    "type": "DISCREPANCY",
    "auditId": "9f2c…",
    "alertId": "1c7a…",
    "severity": "CRITICAL",
    "deepLink": "alohawin://alertas/9f2c…"
  }
}
```

- `notification` (visible) + `data` (para deep link y analítica).
- No usar solo `data`: en segundo plano Android no muestra nada y se perdería la alerta.
- En iOS, `thread-id` agrupa por auditoría.
- En Android, `channel_id=descuadres`, prioridad `high`, sonido por defecto.

Para WhatsApp, el backend siempre inicia la conversación con la plantilla aprobada `alohawin_alerta_descuadre` y cinco variables en este orden:

| # | Variable | Origen |
|---|---|---|
| 1 | Sucursal | `locations.name` |
| 2 | Bebida | `beverages.name` |
| 3 | Mensaje | `discrepancy_alerts.message` |
| 4 | Severidad | `Crítica`, `Alta`, `Media` o `Baja` |
| 5 | Fecha de negocio | `shift_audits.business_date` |

El texto de la plantilla debe respetar ese orden. Si se cambia la plantilla en Meta, hay que cambiar también `WHATSAPP_TEMPLATE_NAME` y el orden en el backend.

## 5. Canal principal: WhatsApp Cloud API

### 5.1 Destinatarios

Por cada alerta se encola un mensaje para cada Jefe que cumpla **todas** estas condiciones:

- Rol `MANAGER`.
- Cuenta activa (`users.is_active`).
- Asignado a la sucursal de la auditoría (`user_locations`).
- `whatsapp_alerts_enabled = true`.
- Teléfono no nulo, normalizado a E.164 (`+5215512345678`).

Solo se envían alertas con severidad igual o superior a `WHATSAPP_MIN_SEVERITY` (por defecto `HIGH`). Las de severidad menor quedan en la bandeja in-app.

Si no hay destinatarios, se registra `reason='no_recipients'`, no se reintenta para siempre y la alerta sigue visible en la app.

### 5.2 Plantilla y encolado

La conversación se inicia con una **plantilla aprobada** de categoría *Utility*. No se envía texto libre: Meta rechaza los mensajes fuera de la ventana de 24 horas si no usan plantilla.

```text
AlohaWin: {{1}} reporta un descuadre en {{2}}. {{3}}
Severidad: {{4}}. Fecha: {{5}}.
```

El encolado ocurre dentro del mismo worker que crea las alertas:

```text
INSERT whatsapp_deliveries (
  audit_id, alert_id, recipient_id, phone_e164,
  dedupe_key, template_name, template_language, variables, severity
)
ON CONFLICT (dedupe_key) DO NOTHING
```

- `dedupe_key = WA:{alertId}:{recipientId}` evita duplicados si el outbox se reintenta.
- `variables` guarda el arreglo JSON con las cinco variables en orden.
- El aviso de `NO_BASELINE` también se encola, con severidad `MEDIUM` y un mensaje distinto, sin inventar un descuadre.

### 5.3 Envío y estados

```text
QUEUED ──▶ SENDING ──▶ SENT
   ▲           │
   └───────────┴──▶ FAILED (tras 5 intentos)
                    SKIPPED (canal apagado)
```

- El worker corre cada 5 segundos dentro del proceso de la API (`WORKERS_ENABLED=true`).
- Reclama una entrega con `SELECT … FOR UPDATE SKIP LOCKED`, así varias instancias no envían la misma fila.
- Reintentos con backoff exponencial: 30 s, 60 s, 120 s, 240 s… hasta un máximo de 900 s.
- Tras 5 intentos pasa a `FAILED` y guarda `error_code` y `last_error`.
- Una entrega que quedó en `SENDING` por más de 5 minutos se devuelve a `QUEUED`.
- En desarrollo, `WHATSAPP_DRY_RUN=true` devuelve un id `dry-run-…` y marca `SENT` sin llamar a Meta.

### 5.4 Visibilidad operativa

La PWA muestra **Mi cuenta → Estado de WhatsApp**:

- Canal activo/apagado, modo prueba/real y credenciales completas/faltantes.
- Severidad mínima, plantilla e idioma.
- Conteos por estado.
- Últimos 20 envíos con teléfono, severidad, fecha y error.

También está disponible en `GET /v1/whatsapp/status` (solo Jefe).

### 5.5 Anti-spam y fiabilidad

- Una entrega por alerta y Jefe; el detalle se ve al abrir la app.
- No se encolan alertas en estado `DISMISSED`.
- El WhatsApp no depende de la PWA: si el iPhone está bloqueado, la notificación la muestra la app de WhatsApp.
- Si Meta está caído, las alertas no se pierden: quedan en la bandeja y la cola reintenta.
- El worker de WhatsApp es independiente del de push: el fallo de uno no bloquea al otro.

## 6. Implementación FCM (canal complementario)

### 6.1 Registro de dispositivos

1. Al iniciar sesión, la app pide permiso de notificaciones (con contexto: "Te avisaremos si hay un descuadre").
2. Obtiene el token FCM y hace `POST /devices/push-token` con `platform`, `deviceId`, `appVersion`.
3. Escucha `onTokenRefresh` y actualiza el token.
4. Al cerrar sesión, `DELETE /devices/push-token` (desactiva el token de ese dispositivo).
5. El backend mantiene `device_tokens` activos por usuario. Un jefe puede tener teléfono y tablet.

### 6.2 Envío

- Firebase Admin SDK con Application Default Credentials (service account en Secret Manager).
- `sendEachForMulticast` en lotes de hasta 500 tokens.
- Solo tokens activos de usuarios con rol `MANAGER` asignados a la sucursal del reporte.
- Si un token devuelve `NOT_REGISTERED` o `INVALID_ARGUMENT`, se desactiva (`is_active=false`) y se registra.
- Si no hay tokens, se registra `NO_RECIPIENTS` y se muestra la alerta in-app; no se reintenta para siempre.
- Deduplicación: `dedupe_key = alert_group:{auditId}:{recipientId}:{token}`. Evita doble push si el worker se reintenta.
- TTL: 24 horas para que no llegue una alerta vieja al día siguiente.
- `collapse_key`/`apns-collapse-id`: `descuadres-{auditId}` para reemplazar una notificación previa de la misma auditoría.

### 6.3 Prioridad y teléfono bloqueado

**Android**

```json
{
  "android": {
    "priority": "high",
    "notification": {
      "channel_id": "descuadres",
      "sound": "default",
      "click_action": "OPEN_ALERTS"
    }
  }
}
```

El canal debe crearse en la app con `importance: max`, `visibility: public`, vibración y luces. Si el usuario lo silencia, se respeta; la alerta sigue en la bandeja in-app.

**iOS**

```json
{
  "apns": {
    "headers": { "apns-priority": "10" },
    "payload": {
      "aps": {
        "sound": "default",
        "badge": 1,
        "thread-id": "descuadres",
        "interruption-level": "time-sensitive"
      }
    }
  }
}
```

`time-sensitive` requiere la entitlement correspondiente. Para alertas realmente críticas existe `critical` (requiere aprobación de Apple); no se asume en v1. Aun con `active`, la notificación se muestra en pantalla bloqueada.

### 6.4 Entrega fiable: outbox + worker

```text
Sello del reporte
   └─ INSERT notification_outbox (misma transacción)
         event_type = REPORT_SEALED
         dedupe_key = REPORT_SEALED:{reportId}
              │
              ▼
Worker (cada 5 s o Cloud Tasks)
   ├─ UPDATE … SET status='PROCESSING' WHERE id = (
   │     SELECT id FROM notification_outbox
   │     WHERE status='PENDING' AND available_at <= now()
   │     ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1
   │  ) RETURNING *
   ├─ ejecuta auditoría
   ├─ INSERT ALERTS_CREATED
   └─ marca DONE / FAILED con backoff
              │
              ▼
Push worker (complementario)
   ├─ arma mensaje
   ├─ envía FCM
   ├─ registra push_deliveries
   └─ reintenta 3 veces: 30 s, 2 min, 10 min
```

- Si el worker cae, el evento sigue en la tabla.
- Si FCM falla, no se pierde la alerta: queda `push_deliveries.status='FAILED'` y se reintenta.
- Si WhatsApp falla, la cola `whatsapp_deliveries` reintenta con backoff y la alerta sigue en la bandeja in-app.
- Cloud Scheduler ejecuta un barrido cada minuto como red de seguridad.
- En Cloud Run, el worker necesita `min-instances=1` para latencia baja; alternativa: Cloud Tasks llama al endpoint interno tras el sello.

### 6.5 Anti-spam

- Una notificación por auditoría y jefe, no una por bebida. El detalle se ve al abrir.
- Si hay más de 3 alertas en 5 minutos para la misma sucursal, agrupar: "3 descuadres detectados en Almacén Centro. Toca para revisar."
- No notificar alertas ya `RESOLVED`/`DISMISSED`.
- Recordatorio opcional si una alerta `CRITICAL` sigue `OPEN` después de 30 minutos (máximo 1 recordatorio).
- El jefe puede configurar "no molestar" para severidades bajas; `CRITICAL` siempre interrumpe salvo que desactive explícitamente todo.

## 7. Código de referencia

| Archivo | Contenido |
|---|---|
| [`backend/src/modules/reports/seal-report.ts`](../backend/src/modules/reports/seal-report.ts) | Sellado transaccional, hash canónico y firma Ed25519. |
| [`backend/src/modules/audits/run-shift-audit.ts`](../backend/src/modules/audits/run-shift-audit.ts) | Comparación, severidad, inserción idempotente y encolado. |
| [`backend/src/modules/audits/audit-copy.ts`](../backend/src/modules/audits/audit-copy.ts) | Mensajes en español, singular/plural y agrupación. |
| [`backend/src/modules/notifications/whatsapp.ts`](../backend/src/modules/notifications/whatsapp.ts) | Destinatarios, plantilla, encolado y dry-run. |
| [`backend/src/modules/notifications/whatsapp-worker.ts`](../backend/src/modules/notifications/whatsapp-worker.ts) | Claim `SKIP LOCKED`, estados, backoff y errores de Meta. |
| [`backend/src/modules/notifications/push.ts`](../backend/src/modules/notifications/push.ts) | FCM HTTP v1 (complementario), lotes, tokens inválidos. |
| [`backend/src/modules/notifications/outbox-worker.ts`](../backend/src/modules/notifications/outbox-worker.ts) | Claim `SKIP LOCKED`, reintentos y handlers. |
| [`backend/src/modules/analytics/insights.ts`](../backend/src/modules/analytics/insights.ts) | Copy de KPIs, cobertura y pedido sugerido. |
| [`schema/schema.sql`](../schema/schema.sql) | Triggers de inmutabilidad, outbox y vistas. |
| [`schema/migrations/001_whatsapp_notifications.sql`](../schema/migrations/001_whatsapp_notifications.sql) | Tabla `whatsapp_deliveries`, estados y triggers. |

### 7.1 Ejemplo mínimo del núcleo (pseudo-TypeScript)

```ts
const expected = previousClosing.items; // Map<beverageId, qty>
const counted = opening.items;          // Map<beverageId, qty>

for (const beverageId of union(expected.keys(), counted.keys())) {
  const exp = expected.get(beverageId);
  const cnt = counted.get(beverageId);

  if (exp === undefined) continue;                 // bebida nueva
  if (cnt === undefined) {
    alerts.push(finding(beverageId, exp, 0, "MISSING_COUNT"));
    continue;
  }

  const diff = cnt - exp;
  if (Math.abs(diff) <= tolerance(beverageId)) continue;

  alerts.push(finding(beverageId, exp, cnt, diff < 0 ? "SHORTAGE" : "SURPLUS"));
}
```

La implementación completa, con SQL, transacciones y outbox, está en los archivos enlazados.

## 8. Trigger SQL de respaldo

Además del servicio, la base tiene un trigger que encola el evento cuando un reporte pasa a `SEALED`. Así, aunque un endpoint futuro olvide encolar, la alerta no se pierde:

```sql
CREATE FUNCTION enqueue_report_sealed_outbox() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'SEALED'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'SEALED') THEN
    INSERT INTO notification_outbox (event_type, aggregate_id, dedupe_key, payload)
    VALUES (
      'REPORT_SEALED',
      NEW.id,
      'REPORT_SEALED:' || NEW.id,
      jsonb_build_object(
        'reportId', NEW.id,
        'type', NEW.report_type,
        'locationId', NEW.location_id,
        'businessDate', NEW.business_date
      )
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
```

**Importante:** el trigger **no** llama a FCM ni hace HTTP. Solo escribe en el outbox; el worker es quien habla con Firebase. Un trigger que hace red bloquea transacciones y es imposible de reintentar de forma segura.

## 9. Verificación de la firma

```text
GET /internal/reports/{id}/verify
→ {
    valid: true,
    contentHash: "…",
    prevHash: "…",
    signature: "…",
    employeeId: "…",
    sealedAt: "…",
    keyId: "2026-01"
  }
```

Pasos:

1. Reconstruir el JSON canónico exactamente como se firmó (orden de claves y de ítems).
2. Calcular SHA-256 y comparar con `content_hash`.
3. Verificar Ed25519 con la clave pública asociada a `signing_key_id`.
4. Comprobar que `prev_hash` coincide con el reporte anterior de la cadena.
5. Confirmar que `employee_id` corresponde al usuario autenticado en el `audit_log` del sello.

Si algo falla, se marca el reporte como `SIGNATURE_INVALID` en el log y se alerta al equipo técnico; no se notifica al jefe como descuadre.

## 10. Casos límite

| Caso | Comportamiento |
|---|---|
| No hay cierre de ayer | `NO_BASELINE`; WhatsApp y push informativos "No hay cierre para comparar", sin acusar diferencias. |
| Cierre de hace 3 días | Se compara, `gap_days=3`, severidad mínima `MEDIUM`, mensaje aclara el gap. |
| Apertura sin cierre previo y sin historial | Se registra la apertura; no se alerta descuadre. |
| Bebida nueva | Se ignora en la comparación; aparece en catálogo. |
| Bebida descontinuada | Se ignora si `is_active=false`; si estaba en el cierre, se registra como informativa. |
| Diferencia dentro de tolerancia | No se crea alerta; queda en el detalle de la auditoría como "dentro de tolerancia". |
| Reporte anulado | Alertas pasan a `DISMISSED` con motivo; no se envían más WhatsApp ni push. |
| El jefe no tiene teléfono o WhatsApp activo | La alerta queda en la bandeja in-app; se registra `no_recipients` y no se reintenta para siempre. |
| El jefe no tiene token FCM | Se registra y se muestra en el centro de notificaciones; email opcional fase 2. |
| WhatsApp devuelve error de Meta | Se reintenta con backoff; tras 5 intentos queda `FAILED` con `last_error`. |
| FCM devuelve token inválido | Se desactiva el token y se reintenta con los demás. |
| Reloj del teléfono incorrecto | No afecta: las fechas las calcula el servidor. |
| Reintento del worker | Idempotente por `opening_report_id`, `(audit_id, beverage_id)` y `dedupe_key`. |

## 11. Pruebas recomendadas

### Unitarias

- Comparación: falta, sobra, igual, tolerancia, bebida nueva, no contada, cierre de hace N días.
- Severidad en los límites: 2%, 5%, 10%, 24 unidades.
- Copy: singular/plural, nombres largos, truncado a 180 caracteres, múltiples bebidas.
- Firma: mismo payload produce la misma verificación; un byte distinto falla.
- Idempotencia: dos ejecuciones seguidas generan una sola auditoría y una sola alerta.

### Integración

- Sellar apertura con cierre de ayer de 40 vs 35 → `shift_audits.result=MISMATCH`, alerta `CRITICAL`, outbox `ALERTS_CREATED`.
- Sellar cierre después de la apertura → se audita la apertura pendiente.
- Anular reporte → alertas `DISMISSED`.
- La alerta `CRITICAL` encola una fila en `whatsapp_deliveries` por Jefe con teléfono y la marca `SENT` en dry-run.
- Una severidad menor a `WHATSAPP_MIN_SEVERITY` no encola WhatsApp pero sí queda en la bandeja.
- Un Jefe sin teléfono o con `whatsapp_alerts_enabled=false` no recibe entrega y se registra el motivo.
- Meta simulado con error → reintenta con backoff y termina en `FAILED` tras 5 intentos.
- FCM simulado con token inválido → se desactiva y no se reintenta infinitamente.
- Worker caído y reiniciado → procesa outbox y colas pendientes sin duplicar.

### E2E

- Empleado sin señal sella al recuperar → el Jefe recibe el WhatsApp en segundos.
- Teléfono del Jefe bloqueado → el WhatsApp se muestra igual; al abrir la PWA la alerta está en la bandeja.
- Dos jefes en la misma sucursal → ambos reciben WhatsApp; el que resuelve actualiza el estado para el otro.
- La PWA cerrada o desinstalada no impide la entrega del WhatsApp.

## 12. Runbook operativo

| Síntoma | Revisar | Acción |
|---|---|---|
| No llega el WhatsApp | `WHATSAPP_ENABLED`, `WHATSAPP_DRY_RUN`, teléfono del Jefe, `whatsapp_alerts_enabled`, sucursal asignada | Revisar **Mi cuenta → Estado de WhatsApp** y corregir la configuración. |
| WhatsApp en modo prueba | `WHATSAPP_DRY_RUN=true` | Poner `WHATSAPP_DRY_RUN=false` y reiniciar la API. |
| Meta responde 132000 | Variables de la plantilla no coinciden | Ajustar la plantilla o el orden de las cinco variables. |
| Meta responde 190 | Token vencido o revocado | Generar token permanente nuevo. |
| Meta responde 131047 | Mensaje libre fuera de la ventana de 24 h | Usar siempre la plantilla aprobada. |
| Entregas en `FAILED` | `last_error`, `attempts`, credenciales | Corregir la causa y reencolar; se agotan a los 5 intentos. |
| Cola de WhatsApp crece | Worker apagado o Meta lento | Revisar `WORKERS_ENABLED`, logs y `next_attempt_at`. |
| No llegan push FCM | `notification_outbox` pendiente, worker logs, tokens activos | Reiniciar worker, revisar credenciales FCM. |
| Push duplicadas | `push_deliveries.dedupe_key`, reintentos | Verificar clave y idempotencia del handler. |
| Alertas falsas por tolerancia | `beverages.count_tolerance`, calidad de conteos | Ajustar tolerancia y reforzar doble conteo. |
| Outbox crece | Worker caído, FCM o Meta lento | Escalar worker, revisar `last_error`. |
| Firma inválida | Clave rotada, orden canónico, migración | Verificar `signing_key_id` y función de canonicalización. |
| Jefe sin notificaciones push | Permiso del sistema, canal silenciado, token | Guía in-app para reactivar; re-registrar token. |

## 13. Métricas de éxito

- Tiempo medio sello → WhatsApp < 10 s (p95).
- Tasa de entregas WhatsApp `SENT`/`DELIVERED` > 98% de las encoladas.
- Tasa de alertas resueltas en < 24 h.
- Falsos positivos < 5% (medido con revisión del jefe).
- Porcentaje de cierres con apertura conciliada > 95%.
- Tasa de entrega FCM > 98% de tokens activos (canal complementario).
