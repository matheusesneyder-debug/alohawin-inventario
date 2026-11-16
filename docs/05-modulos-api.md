# 05 · Módulos, API y flujo de sincronización

## 1. Estructura del repositorio

Monorepo con pnpm + Turborepo para compartir tipos, validaciones y textos entre app y backend.

```text
alohawin/
├── apps/
│   ├── mobile/                     # Expo + React Native + TypeScript
│   │   ├── app/                    # Expo Router
│   │   │   ├── (auth)/login.tsx
│   │   │   ├── (employee)/
│   │   │   │   ├── hoy.tsx
│   │   │   │   ├── conteo/[type].tsx
│   │   │   │   ├── auditoria/[id].tsx
│   │   │   │   └── historial.tsx
│   │   │   ├── (manager)/
│   │   │   │   ├── inicio.tsx
│   │   │   │   ├── alertas.tsx
│   │   │   │   ├── equipo.tsx
│   │   │   │   ├── pedidos.tsx
│   │   │   │   └── bebida/[id].tsx
│   │   │   └── _layout.tsx
│   │   ├── src/
│   │   │   ├── features/auth/
│   │   │   ├── features/inventory/
│   │   │   ├── features/manager/
│   │   │   ├── features/notifications/
│   │   │   ├── components/         # DonutChart, ActionCard, StatusPill…
│   │   │   ├── design/             # tokens, tipografía, temas
│   │   │   ├── lib/                # api, secure-store, offline-queue
│   │   │   └── store/
│   │   └── app.config.ts
│   └── api/                        # Fastify + TypeScript
│       ├── src/
│       │   ├── modules/
│       │   │   ├── auth/
│       │   │   ├── users/
│       │   │   ├── catalog/
│       │   │   ├── reports/
│       │   │   ├── audits/
│       │   │   ├── insights/
│       │   │   ├── suggestions/
│       │   │   ├── orders/
│       │   │   ├── alerts/
│       │   │   ├── devices/
│       │   │   └── audit-log/
│       │   ├── jobs/
│       │   │   ├── outbox-worker.ts
│       │   │   ├── suggestions-job.ts
│       │   │   └── accuracy-rollup.ts
│       │   ├── plugins/            # auth, rbac, errors, rate-limit
│       │   ├── lib/                # db, fcm, crypto, timezone
│       │   └── server.ts
│       └── migrations/
├── packages/
│   ├── shared/                     # Zod, tipos, constantes
│   │   └── src/
│   │       ├── schemas/report.ts
│   │       ├── schemas/alert.ts
│   │       ├── copy/es.ts
│   │       └── types.ts
│   └── ui-tokens/                  # colores y tipografía compartidos
├── schema/schema.sql               # línea base PostgreSQL
├── docs/
├── prototype/
└── package.json
```

> **Implementación actual:** la API vive en [`backend/src/`](../backend/src/) y la PWA del Jefe en [`app/`](../app/). La PWA se sirve desde la misma API en `/`, y los endpoints quedan bajo `/v1`. El árbol anterior describe la organización objetivo para una app móvil nativa; los módulos implementados hoy son `auth`, `users`, `locations`, `catalog`, `reports`, `alerts`, `dashboard`, `notifications` y `whatsapp`.

## 2. Módulos de la app móvil

### 2.1 Autenticación

- Login usuario/contraseña, mostrar/ocultar, "recordarme" con refresh token seguro.
- Bloqueo tras N intentos; mensaje genérico "Usuario o contraseña incorrectos" (no revelar si el usuario existe).
- Tras login: guardar tokens en Keychain/Keystore, cargar `/me`, registrar token FCM, decidir ruta por rol.
- Logout: revocar refresh, desactivar token FCM, limpiar cache y SQLite.

### 2.2 Empleado · Hoy

- Saludo, fecha de negocio, sucursal.
- Tarjetas de tareas:
  - Apertura (pendiente/enviada, hora).
  - Entradas del día (lista, botón "Registrar entrada").
  - Cierre (pendiente/enviado; bloqueado hasta que exista apertura).
  - Auditoría especial (si el jefe la solicitó).
- Barra de progreso del turno: "2 de 3 registros enviados".
- Banner si hay alerta de descuadre de su turno: "El jefe pidió un reconteo" con CTA.
- Estado offline visible.

### 2.3 Empleado · Conteo

- Selector de tipo (`OPENING`, `ENTRY`, `CLOSING`, `SPECIAL_AUDIT`).
- Buscador y filtro por categoría; scroll virtualizado.
- Cada fila: bebida, unidad, campo numérico grande, botones `−`/`+`, nota opcional.
- Entradas: proveedor, factura/remito, cantidad en cajas o unidades.
- Cierre: campo de merma opcional ("se rompió / venció") y nota.
- Resumen antes de enviar: total de ítems, bebidas sin contar (alerta), diferencia contra apertura (solo informativa para el empleado; la alerta formal la genera el backend).
- Botón "Enviar al jefe" con confirmación; estados `QUEUED`, `SYNCING`, `SEALED`, `ERROR`.
- Nunca permitir editar un reporte ya sellado; sí "Crear corrección" (si la política lo permite) o pedir al jefe un reconteo.

### 2.4 Empleado · Historial

- Lista por fecha, tipo, hora, estado (sellado/pendiente/error).
- Detalle con hash corto y sello "Firmado por {nombre}".
- Filtros por tipo y fecha.

### 2.5 Jefe · Inicio

Componentes:

- `GreetingHeader`
- `HeroSalesCard`
- `StockDonut` + `StockSheet`
- `ActionCard` (pedido sugerido)
- `InsightCard` (más vendida, sorpresa, descuadre)
- `TeamProgress`
- `OfflineBanner` / `RefreshHint`

Lógica:

- Una sola llamada `GET /dashboard?locationId&date` que devuelve todo el resumen (evita 6 requests).
- Refresco al volver a foco cada 60 s; pull-to-refresh.
- Datos cacheados por sucursal/fecha; si falla la red, mostrar cache con timestamp.

### 2.6 Jefe · Alertas

- Lista paginada por cursor, filtros.
- Detalle con comparación, notas y acciones.
- "Pedir reconteo" crea una tarea y notifica al empleado; no modifica cantidades.
- "Marcar revisada" exige motivo; actualiza estado y `audit_log`.

### 2.7 Jefe · Equipo

- `GET /team/scorecard?locationId&period=month`.
- Tarjetas con precisión, etiqueta, incidencias y tendencia.
- Detalle con historial de reportes e incidencias.
- "Enviar recordatorio" → push al empleado (rate limited).

### 2.8 Jefe · Pedidos

- Sugerencias generadas por job; aprobar/ajustar/descartar.
- Órdenes en camino e historial.
- "Marcar como recibido" abre un formulario de entrada precargado; al sellar, se registra `ENTRY` y se cierra la orden.

### 2.9 Notificaciones

- Registro/renovación de token FCM.
- Manejo de deep links: `alohawin://alertas/{auditId}`, `alohawin://pedidos/{orderId}`, `alohawin://auditoria/{requestId}`.
- Canales Android creados al inicio (`descuadres`, `pedidos`, `recordatorios`).
- Centro de notificaciones in-app sincronizado con `push_deliveries`.
- Si el usuario no concede permiso, mostrar guía y mantener alertas in-app.

### 2.10 Offline

- `offline-queue`: cola persistente de reportes y fotos.
- `sync-engine`: reintenta al recuperar red/foreground, con backoff exponencial y jitter.
- `catalog-cache`: bebidas, proveedores y sucursal con versión; se refresca al iniciar sesión y cada 6 h.
- `draft-store`: un borrador por tipo/día para no perder el conteo.

## 3. Módulos del backend

| Módulo | Responsabilidad |
|---|---|
| `auth` | Login, refresh rotativo, logout, bloqueo, hash Argon2id. |
| `users` | CRUD de usuarios, asignación de rol/sucursal, perfil. |
| `catalog` | Bebidas, categorías, proveedores, sucursales, unidades por caja. |
| `reports` | Validación, sellado, hash, firma, anulación controlada, historial. |
| `audits` | Comparación apertura/cierre, severidad, alertas, reconteos. |
| `insights` | KPIs, copy en lenguaje natural, ventas estimadas, comparaciones. |
| `suggestions` | Cobertura, pedido sugerido, priorización, expiración. |
| `orders` | Aprobación idempotente, recepción, historial. |
| `alerts` | Bandeja, acuse, resolución, descarte, notas. |
| `notifications` | Centro in-app, estado del canal y entregas. |
| `whatsapp` | Destinatarios, plantilla, cola, envío y reintentos con Meta. |
| `devices` | Tokens push (canal complementario), plataforma, baja lógica. |
| `audit-log` | Registro append-only de acciones sensibles. |
| `jobs` | Outbox, sugerencias diarias, rollups de precisión, recordatorios. |

### 3.1 Máquina de estados de un reporte

```text
[cliente] DRAFT local
    │ POST /reports/seal
    ▼
[servidor] transacción:
    INSERT DRAFT → items → UPDATE SEALED + firma
    │
    ├── conflicto (ya existe apertura/cierre) → 409, no se crea
    ├── validación fallida → 422
    └── éxito → SEALED (inmutable)
                       │
                       └── jefe autoriza anulación → VOIDED (contenido intacto)
```

### 3.2 Máquina de estados de una alerta

```text
OPEN ──▶ ACKNOWLEDGED (reconteo solicitado)
  │            │
  │            ├──▶ RESOLVED (con nota)
  │            └──▶ OPEN (si el reconteo no se completó, recordatorio)
  ├──▶ DISMISSED (motivo, p. ej. reporte anulado)
  └──▶ RESOLVED (corrección verificada)
```

### 3.3 Máquina de estados de una sugerencia/pedido

```text
Suggestion: OPEN ──▶ APPROVED ──▶ (orden)
                 ├──▶ DISMISSED
                 └──▶ EXPIRED

Order: APPROVED ──▶ SENT ──▶ RECEIVED
            └──▶ CANCELLED (solo antes de SENT)
```

## 4. API REST

Base: `/v1`. JSON. Autenticación `Authorization: Bearer <accessToken>`.
Idempotencia: header `Idempotency-Key` en `POST /reports/seal`, `/suggestions/:id/approve`, `/alerts/:id/recount`.
Paginación: `?cursor=...&limit=20`.
Errores consistentes:

```json
{
  "error": {
    "code": "REPORT_ALREADY_SEALED",
    "message": "Ya existe un cierre para hoy a las 18:42.",
    "details": { "reportId": "…" },
    "requestId": "req_…"
  }
}
```

### 4.1 Autenticación

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| POST | `/auth/login` | público | `{username, password, deviceId}` → tokens + usuario. |
| POST | `/auth/refresh` | público (refresh) | Rotación de refresh token. |
| POST | `/auth/logout` | ambos | Revoca refresh y token push del dispositivo. |
| GET | `/me` | ambos | Perfil, rol y sucursales. |
| POST | `/me/password` | ambos | Cambio de contraseña. |

### 4.2 Catálogo

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| GET | `/catalog` | ambos | Bebidas activas, categorías, proveedores, versión. |
| POST | `/beverages` | jefe | Crear SKU. |
| PATCH | `/beverages/:id` | jefe | Editar umbrales, costo, lead time. |
| GET | `/locations` | ambos | Sucursales permitidas. |

### 4.3 Reportes (empleado)

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| GET | `/reports/today?locationId` | ambos | Estado del día: apertura, entradas, cierre. |
| POST | `/reports/seal` | empleado | Sella un reporte completo. |
| GET | `/reports/:id` | ambos | Detalle (empleado solo si es suyo o de su sucursal). |
| GET | `/reports?from&to&type` | ambos | Historial paginado. |
| GET | `/reports/:id/verify` | jefe | Verifica hash y firma. |
| POST | `/reports/:id/void` | jefe | Anula con motivo (contenido intacto). |
| POST | `/reports/:id/recount` | jefe | Solicita reconteo al empleado. |

**Body de sellado**

```json
{
  "clientUuid": "8b4c2f7e-…",
  "type": "OPENING",
  "locationId": "…",
  "businessDate": "2026-11-05",
  "supplierId": null,
  "invoiceRef": null,
  "notes": "Conteo de bodega principal",
  "items": [
    { "beverageId": "…", "quantity": 40, "unitLabel": "botella", "note": null },
    { "beverageId": "…", "quantity": 120, "unitLabel": "caja x12" }
  ],
  "deviceId": "…",
  "appVersion": "1.4.0"
}
```

Respuesta:

```json
{
  "id": "…",
  "status": "SEALED",
  "sealedAt": "2026-11-05T13:02:11Z",
  "contentHash": "sha256:…",
  "signature": "ed25519:…",
  "signatureKeyId": "2026-01",
  "employee": { "id": "…", "fullName": "Juan Pérez" }
}
```

### 4.4 Auditoría general

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| POST | `/audit-requests` | jefe | Crea solicitud de auditoría total. |
| GET | `/audit-requests?status=pending` | empleado | Tareas asignadas. |
| POST | `/audit-requests/:id/start` | empleado | Marca en progreso. |
| GET | `/audit-requests/:id` | ambos | Detalle y alcance. |

### 4.5 Dashboard y analítica

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| GET | `/dashboard?locationId&date` | jefe | Resumen agregado: hero, semáforo, sugerencias, progreso, alertas. |
| GET | `/insights/sales?locationId&date` | jefe | Ventas estimadas, comparación, top, sorpresas. |
| GET | `/insights/beverage/:id?locationId` | jefe | Serie de 14/30 días, stock, cobertura, explicación. |
| GET | `/stock/semaforo?locationId` | jefe | Bebidas agrupadas por estado. |
| GET | `/team/scorecard?locationId&period` | jefe | Precisión por empleado. |
| GET | `/team/:id/detail` | jefe | Historial e incidencias. |

### 4.6 Sugerencias y pedidos

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| GET | `/suggestions?locationId` | jefe | Tarjetas de pedido con rationale. |
| POST | `/suggestions/:id/approve` | jefe | Genera orden idempotente. |
| POST | `/suggestions/:id/dismiss` | jefe | Descarta con motivo. |
| GET | `/orders?status` | jefe | Sugerencias/órdenes. |
| GET | `/orders/:id` | jefe | Detalle. |
| POST | `/orders/:id/send` | jefe | Marca enviada al proveedor. |
| POST | `/orders/:id/receive` | jefe | Crea entrada y cierra orden. |
| POST | `/orders/:id/cancel` | jefe | Solo antes de enviar. |

### 4.7 Alertas y notificaciones

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| GET | `/alerts?status&severity&cursor` | jefe | Bandeja. |
| GET | `/alerts/:id` | jefe | Detalle con reportes. |
| POST | `/alerts/:id/acknowledge` | jefe | Revisada / reconteo solicitado. |
| POST | `/alerts/:id/resolve` | jefe | Resuelta con nota. |
| POST | `/alerts/:id/dismiss` | jefe | Descarta con motivo. |
| GET | `/notifications` | ambos | Centro in-app. |
| POST | `/notifications/:id/read` | ambos | Marca leída (push o WhatsApp). |
| GET | `/whatsapp/status` | jefe | Estado del canal, conteos y últimos envíos. |
| POST | `/devices/push-token` | ambos | Registra/actualiza token push (complementario). |
| DELETE | `/devices/push-token` | ambos | Desactiva token del dispositivo. |

### 4.8 Internos (no expuestos al público)

| Método | Ruta | Autorización | Descripción |
|---|---|---|---|
| POST | `/internal/outbox/dispatch` | Cloud Tasks/OIDC | Fuerza procesamiento del outbox. |
| POST | `/internal/suggestions/refresh` | Scheduler | Recalcula sugerencias. |
| POST | `/internal/rollups/accuracy` | Scheduler | Recalcula precisión. |
| POST | `/internal/reports/:id/verify` | servicio | Verificación de firma. |

## 5. Matriz de permisos (RBAC)

| Recurso | Empleado | Jefe |
|---|---|---|
| Ver su perfil | ✅ | ✅ |
| Crear reporte en su sucursal | ✅ | ❌ (solo consulta) |
| Ver reportes de su sucursal | Solo los propios | ✅ |
| Anular reporte | ❌ | ✅ con motivo |
| Ver dashboard/analítica | ❌ | ✅ |
| Ver precisión de otros | ❌ | ✅ |
| Aprobar pedido | ❌ | ✅ |
| Resolver alerta | ❌ | ✅ |
| Crear/editar usuarios | ❌ | ✅ (si se habilita) |
| Solicitar auditoría total | ❌ | ✅ |
| Recibir alertas de descuadre (WhatsApp + in-app) | ❌ | ✅ |
| Ver estado del canal de WhatsApp | ❌ | ✅ |

El backend aplica el filtro por `location_id` de `user_locations`; nunca confía en un `locationId` del cliente sin verificar pertenencia.

## 6. Sincronización y contratos

- Zod en `packages/shared` valida el body en la app y en la API. Un solo esquema, dos usos.
- La app genera `clientUuid` (UUID v4) al crear el borrador, no al enviar.
- El servidor responde `200` con el reporte existente si el `client_uuid` ya fue sellado (idempotencia).
- La app guarda el `contentHash` y la firma para mostrarlos en el historial.
- Catálogo versionado: `GET /catalog` devuelve `version`; si cambia, se invalida el cache local.
- Los importes se manejan en centavos o `numeric` serializado como string, nunca `float`.

## 7. Manejo de errores de negocio

| Código | HTTP | Cuándo | Mensaje al usuario |
|---|---|---|---|
| `INVALID_CREDENTIALS` | 401 | Login fallido. | "Usuario o contraseña incorrectos." |
| `ACCOUNT_LOCKED` | 423 | Demasiados intentos. | "Cuenta bloqueada temporalmente. Intenta en 15 minutos." |
| `LOCATION_FORBIDDEN` | 403 | Sucursal no asignada. | "No tienes acceso a esta sucursal." |
| `OPENING_REQUIRED` | 409 | Cierre sin apertura. | "Primero registra la apertura de hoy." |
| `REPORT_ALREADY_SEALED` | 409 | Ya existe apertura/cierre. | "Ya existe un cierre hoy a las 18:42." |
| `INVALID_ITEM` | 422 | Bebida inactiva o cantidad inválida. | "Revisa las bebidas marcadas." |
| `IDEMPOTENCY_CONFLICT` | 409 | Misma clave con contenido distinto. | "Este envío ya fue procesado. Actualiza la pantalla." |
| `SUGGESTION_EXPIRED` | 410 | Sugerencia vieja. | "Esta sugerencia ya no está vigente. Actualizamos el panel." |
| `ORDER_ALREADY_EXISTS` | 409 | Aprobar dos veces. | "Este pedido ya fue generado." |
| `PUSH_TOKEN_INVALID` | 422 | Token FCM inválido. | Silencioso; la app lo renueva. |

## 8. Despliegue

```text
GitHub Actions
  ├─ lint + typecheck + tests
  ├─ build imagen API + PWA
  ├─ migraciones (job separado, con backup)
  ├─ deploy API/PWA → Cloud Run (0–N instancias)
  ├─ deploy Worker → Cloud Run (min=1) o WORKERS_ENABLED en una réplica
  └─ EAS Build/Update → Android/iOS (fase 2)
```

- Variables/secretos: `DATABASE_URL`, `JWT_SECRET`, `SIGNING_PRIVATE_KEY_PEM`, `SIGNING_KEY_ID`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE`, `WHATSAPP_MIN_SEVERITY`, `SENTRY_DSN`.
- PWA: se sirve desde `app/` con `@fastify/static`; `PWA_DIR` solo si la carpeta no queda junto al backend.
- Migraciones con backup previo y prueba en staging.
- Health checks: `/health` (proceso) y `/health/db` (conexión). El estado de WhatsApp se consulta en `/v1/whatsapp/status`.
- Feature flags: `WORKERS_ENABLED`, `WHATSAPP_ENABLED`, `WHATSAPP_DRY_RUN`, `suggestions_enabled`, `special_audit_enabled`.

## 9. Pruebas por módulo

| Nivel | Qué se prueba |
|---|---|
| Unitarias | Comparación, severidad, copy, cálculo de cobertura, precisión, canonicalización de firma. |
| Integración | Sellado + trigger + outbox + auditoría + WhatsApp (dry run) con PostgreSQL real. |
| Contrato | Zod schemas compartidos, respuestas de API, códigos de error. |
| E2E | PWA en iPhone: login, dashboard, inventario, alertas, equipo y recepción del WhatsApp. |
| Carga | 50 sellados simultáneos, 10k ítems, worker con 1k outbox pendientes. |
| Seguridad | RBAC, IDOR por `locationId`, rate limit, reuso de refresh token. |

## 10. Roadmap de implementación

| Fase | Semanas | Entregable |
|---|---|---|
| 0 | 1 | Descubrimiento, catálogo real, umbrales, zonas horarias, validación de copy. |
| 1 | 2–4 | Auth, usuarios, catálogo, sellado firmado, app empleado (apertura/entrada/cierre). |
| 2 | 4–6 | Auditoría, alertas, WhatsApp, PWA del jefe (Inicio, Inventario, Alertas, Equipo). |
| 3 | 6–8 | Pedidos sugeridos, semáforo, auditoría general, centro de notificaciones. |
| 4 | 8–10 | Offline robusto, fotos de evidencia, reportes exportables, hardening y piloto. |
| 5 | 10–12 | Ajustes con datos reales, tolerancias, entrenamiento, lanzamiento. |

Ver detalle de riesgos, criterios de aceptación y operación en [`06-plan-entrega.md`](06-plan-entrega.md).
