# Backend de referencia

Implementación TypeScript de los tres flujos críticos:

1. **Sellado firmado** de un reporte (`reports/seal-report.ts`).
2. **Auditoría de turnos** y generación de alertas (`audits/run-shift-audit.ts`, `audits/audit-copy.ts`).
3. **Notificación push inmediata** con outbox y FCM (`notifications/push.ts`, `notifications/outbox-worker.ts`).

Incluye también la lógica didáctica de KPIs, pedidos sugeridos y precisión (`analytics/insights.ts`).

> No es una aplicación completa: es el núcleo que se conecta a PostgreSQL y FCM. Los endpoints, middlewares de auth, rate limit y el esquema Zod de la API se describen en [`docs/05-modulos-api.md`](../docs/05-modulos-api.md).

## Requisitos

- Node.js 20+
- PostgreSQL 16 con [`schema/schema.sql`](../schema/schema.sql) aplicado
- Proyecto Firebase con Cloud Messaging habilitado
- Credenciales de servicio con permiso para enviar FCM

## Variables de entorno

```bash
DATABASE_URL=postgres://user:pass@host:5432/alohawin
GOOGLE_APPLICATION_CREDENTIALS=/ruta/service-account.json
FCM_PROJECT_ID=alohawin
SIGNING_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
SIGNING_KEY_ID=2026-01
```

`SIGNING_PRIVATE_KEY_PEM` debe provenir de Secret Manager/KMS en producción. Nunca se versiona en el repositorio.

## Instalación y verificación de tipos

```bash
cd backend
npm install
npm run typecheck
```

## Uso

### 1. Iniciar el worker

```ts
import { Pool } from 'pg';
import { startOutboxWorker } from './src/modules/notifications/outbox-worker.js';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
await startOutboxWorker(pool);
```

El worker procesa `REPORT_SEALED`, `ALERTS_CREATED` y `AUDIT_NO_BASELINE`.

### 2. Sellar un reporte desde el endpoint

```ts
import { sealReport } from './src/modules/reports/seal-report.js';

const sealed = await sealReport(pool, request.user.id, request.body, {
  privateKeyPem: process.env.SIGNING_PRIVATE_KEY_PEM!,
  keyId: process.env.SIGNING_KEY_ID!,
  requestId: request.id,
});
```

- `request.user.id` sale del JWT.
- `request.body.clientUuid` es la clave de idempotencia.
- El trigger de PostgreSQL encola la auditoría/push en la misma transacción.

### 3. Probar la comparación sin base de datos

```ts
import { compareCounts } from './src/modules/audits/run-shift-audit.js';

const findings = compareCounts(
  [
    {
      beverageId: '…',
      name: 'Cerveza Club',
      expected: 40,
      counted: 35,
      tolerance: 0,
      isActive: true,
    },
  ],
  1,
);
// findings[0].kind === 'SHORTAGE'
// findings[0].severity === 'CRITICAL' (5/40 = 12,5%)
// findings[0].message === 'Faltan 5 unidades de Cerveza Club entre el cierre de ayer y la apertura de hoy.'
```

## Decisiones de implementación

| Tema | Decisión |
|---|---|
| Fecha de negocio | Se calcula con la zona horaria de `locations`, no con el reloj del teléfono. |
| Idempotencia | `client_uuid` + `Idempotency-Key`; el worker usa `UNIQUE(opening_report_id)` y `UNIQUE(audit_id, beverage_id)`. |
| Firma | Ed25519 sobre `prev_hash + content_hash + employee_id + sealed_at`; el hash cubre el JSON canónico. |
| Inmutabilidad | Trigger de PostgreSQL; la anulación es la única transición permitida y conserva el contenido. |
| Push | Se envía después del commit; si FCM falla, el outbox reintenta con backoff. |
| Copy | Se genera en el servidor; la app solo pinta el texto. |
| Tokens inválidos | Se desactivan en `device_tokens` al recibir error de FCM. |

## Pruebas sugeridas

- `compareCounts` con faltantes, sobrantes, tolerancia, bebida nueva y no contada.
- Sellado duplicado con el mismo `client_uuid` → mismo reporte.
- Dos aperturas el mismo día → `REPORT_ALREADY_SEALED`.
- Modificación de un reporte sellado → excepción de integridad.
- Worker reiniciado con outbox pendiente → sin duplicados.
- FCM simulado con token inválido → token desactivado y entrega marcada `FAILED`.

Ver el plan completo en [`docs/06-plan-entrega.md`](../docs/06-plan-entrega.md).
