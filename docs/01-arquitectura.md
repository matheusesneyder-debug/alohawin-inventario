# 01 · Arquitectura de software

## 1. Objetivo y alcance

Diseñar una plataforma móvil para que:

- Los **empleados** registren conteos físicos manuales de bebidas: apertura, entradas de proveedor, cierre y auditorías totales solicitadas por el jefe.
- El **jefe** vea analítica explicada en lenguaje natural, reciba alertas de descuadre en tiempo real y apruebe pedidos sugeridos.
- La nube garantice que los reportes sellados sean **inmutables, trazables y atribuibles** a un empleado.

No hay integración con POS, básculas ni lectores. La única fuente de inventario es el conteo humano firmado.

> **Implementación actual (diciembre 2026, v1.2.0):** modo **local**, sin nube obligatoria. La **computadora central** ejecuta PostgreSQL + API Fastify y sirve la PWA en [`app/`](../app/); la PWA se instala ahí en `http://127.0.0.1:8080` y los celulares de la misma red local la usan en `http://<IP-LAN>:8080`. La PWA tiene interfaz de **Empleado** (Conteo: apertura/entrada/cierre y Mis envíos) y de **Gerente** (Inicio, Inventario, Reportes por fecha, Alertas, Equipo). Los reportes sellados se comparten por **WhatsApp directo** con `wa.me/<número del gerente>` y el texto prellenado, sin Meta Cloud API; la cola de Cloud API y Web Push/FCM quedan como canal automático opcional/standby. Ver [`docs/07-pwa-instalacion.md`](07-pwa-instalacion.md).

## 2. Supuestos y restricciones

| Tema | Decisión |
|---|---|
| Conectividad | Intermitente en almacén. La app del empleado debe funcionar offline y sincronizar al recuperar señal. |
| Volumen inicial | 1–20 sucursales, 50–1.000 SKUs, 5–50 usuarios. PostgreSQL de una sola instancia es más que suficiente. |
| Dispositivos | Celulares Android/iOS de empleados y gerente en la red local del negocio, más la computadora central (servidor y PWA instalable). El reporte se comparte por WhatsApp; instalar la PWA en celular requiere HTTPS. |
| Roles | `EMPLOYEE` y `MANAGER`. Sin permisos granulares en v1, pero con tabla `roles` extensible. |
| Idiomas | Español inicial; los textos generados se centralizan para permitir i18n. |
| Moneda / zona horaria | Configurables por sucursal. El "día de negocio" se calcula en la zona de la sucursal, nunca en UTC del servidor. |

## 3. Vista de componentes

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         CLIENTES MÓVILES                             │
│                                                                      │
│  ┌─────────────────────┐          ┌──────────────────────────────┐   │
│  │ App Empleado        │          │ App Jefe                     │   │
│  │ · Hoy               │          │ · Inicio / KPIs didácticos    │   │
│  │ · Conteos offline   │          │ · Semáforo interactivo        │   │
│  │ · Historial         │          │ · Alertas y pedidos           │   │
│  │ · Perfil            │          │ · Equipo / precisión          │   │
│  └─────────┬───────────┘          └──────────────┬───────────────┘   │
│            │ SQLite / MMKV local                 │                   │
└────────────┼─────────────────────────────────────┼───────────────────┘
             │ HTTPS / JWT / TLS                   │ HTTPS · PWA instalable
             ▼                                     ▼
┌──────────────────────────────────────────────────────────────────────┐
│                     API Fastify · Cloud Run                          │
│  auth · users · reports · audits · insights · suggestions · orders   │
│  RBAC · validación Zod · rate limit · logs estructurados             │
└──────────┬───────────────────────────────────────────────┬───────────┘
           │                                               │
           │ transacciones SQL                             │ firma Ed25519
           ▼                                               ▼
┌──────────────────────────────┐                 ┌─────────────────────┐
│ PostgreSQL 16 (Cloud SQL)    │                 │ Secret Manager      │
│ · fuente de verdad           │                 │ · clave de firma    │
│ · outbox transaccional       │                 │ · JWT secrets       │
│ · vistas de analítica        │                 │ · service account   │
│ · triggers de integridad     │                 └─────────────────────┘
└──────────┬───────────────────┘
           │ outbox / jobs
           ▼
┌──────────────────────────────┐        ┌────────────────────────────┐
│ Worker (Cloud Run, min=1)    │───────▶│ WhatsApp Cloud API (Meta)  │
│ · auditoría de turnos        │        │ plantilla aprobada         │
│ · generación de mensajes     │        └────────────┬───────────────┘
│ · envío y reintentos         │                     │
│ · recálculo de métricas      │                     ▼
└──────────┬───────────────────┘        Mensaje al iPhone del Jefe
           │
           ▼
┌──────────────────────────────┐
│ Cloud Storage                │
│ fotos de evidencia, exports  │
└──────────────────────────────┘

Cloud Scheduler ──▶ Worker (recordatorios, rollups, reintentos)
```

## 4. Stack recomendado

| Capa | Tecnología | Motivo |
|---|---|---|
| Móvil | **React Native + Expo (dev build) + TypeScript** | Un solo código para Android/iOS, iteración rápida, ecosistema maduro. |
| Navegación | Expo Router | Rutas por rol y deep links desde notificaciones. |
| Estado servidor | TanStack Query | Cache, reintentos, refresco al volver a foco. |
| Estado local | Zustand + SQLite (`expo-sqlite`) | Borradores de conteo offline y cola de sincronización. |
| Formularios | React Hook Form + Zod | Validación compartida con el backend. |
| Push (complementario) | `@react-native-firebase/messaging` + Notifee | Control de canales Android, prioridad y deep links; requiere dev build (no Expo Go). |
| WhatsApp | **WhatsApp Cloud API** con plantilla aprobada | Canal crítico: llega con la app cerrada y no depende del permiso de notificaciones. |
| API | **Node.js 20 + Fastify + TypeScript** | Bajo overhead, validación rápida, fácil de desplegar en Cloud Run. |
| ORM / SQL | **Drizzle ORM** o SQL parametrizado | Tipado y migraciones; las vistas y triggers viven en SQL. |
| Base de datos | **PostgreSQL 16** (Cloud SQL o Supabase) | Integridad relacional, agregaciones, transacciones, `SKIP LOCKED`. |
| Auth | Usuario + contraseña con **Argon2id** y JWT corto + refresh rotativo | El requisito pide usuario/contraseña, no email social. |
| Firma | **Ed25519** con clave privada en Secret Manager/KMS | Firma asimétrica verificable; no se puede falsificar desde el cliente. |
| Archivos | Cloud Storage / S3 | Fotos de evidencia y exportaciones. |
| Observabilidad | OpenTelemetry + Cloud Logging + Sentry | Trazas de una alerta desde el sello hasta WhatsApp. |
| Infra | Terraform + Cloud Run + Cloud Scheduler | Reproducible y de bajo costo. |

### ¿Por qué no Firestore?

Firestore es excelente para sincronización en tiempo real, pero aquí el valor está en:

- comparar ayer contra hoy con integridad referencial;
- evitar dobles conteos con restricciones únicas;
- calcular precisión y coberturas con SQL;
- mantener una cadena de firmas y un `audit_log` inmutable;
- ejecutar un `outbox` transaccional junto al sellado.

PostgreSQL cubre todo eso sin funciones adicionales. La app móvil igualmente funciona offline con SQLite; la sincronización se resuelve con una cola idempotente.

### ¿Supabase?

Válido si se quiere acelerar: ofrece PostgreSQL, Auth y Storage. La lógica de auditoría y push debe vivir en un servicio aparte (Edge Function o Cloud Run) porque las notificaciones FCM con credenciales de servicio y los reintentos requieren un proceso controlado. El esquema y el código de este documento son compatibles.

## 5. Flujo principal de datos

### 5.1 Empleado registra un conteo

1. Abre la app; login con usuario/contraseña.
2. La app descarga el catálogo activo de su sucursal (cache local).
3. Selecciona el tipo de registro: **Apertura**, **Entrada** o **Cierre**.
4. Captura cantidades por bebida. Puede escribir "2 cajas" y la app convierte a unidades con `units_per_case`, mostrando ambas.
5. Si no hay señal, el borrador queda en SQLite con un `client_uuid` generado en el dispositivo.
6. Al pulsar **Enviar al jefe**, la app hace `POST /reports/seal` con `Idempotency-Key = client_uuid`.
7. El backend valida, calcula el hash canónico, firma con Ed25519 y sella en una transacción.
8. El trigger de base de datos encola `REPORT_SEALED` en el outbox.
9. La app recibe el reporte sellado (con hash y firma) y lo muestra como **Enviado**.

### 5.2 Nube detecta un descuadre y notifica

1. El worker toma `REPORT_SEALED`.
2. Si es una **apertura**, busca el último cierre sellado de la misma sucursal (idealmente ayer).
3. Compara bebida por bebida con tolerancias configuradas.
4. Inserta `shift_audits` y `discrepancy_alerts` en una transacción.
5. Encola `ALERTS_CREATED`.
6. El worker de alertas arma el mensaje en lenguaje natural, busca los Jefes de esa sucursal con WhatsApp activo y encola una entrega por alerta y destinatario.
7. El worker de WhatsApp envía la plantilla aprobada. El iPhone del Jefe muestra el mensaje aunque la PWA esté cerrada o el teléfono bloqueado.
8. La misma alerta queda en la bandeja in-app; el Jefe la marca como revisada o pide un reconteo, y ambas acciones quedan en `audit_log`.

### 5.3 Jefe aprueba un pedido

1. El job de sugerencias calcula cobertura y pedido óptimo por bebida.
2. El panel muestra tarjetas explicativas.
3. Al pulsar **Aprobar y generar pedido**, el backend crea `purchase_orders` + `purchase_order_items` en una transacción idempotente.
4. La sugerencia pasa a `APPROVED` y queda vinculada a la orden.
5. El jefe puede revisar, exportar o enviar la orden al proveedor (fase 2: email/WhatsApp).

## 6. Offline-first en la app del empleado

### 6.1 Modelo local

```text
local_reports
  client_uuid (PK)
  type
  business_date
  location_id
  status: DRAFT | QUEUED | SYNCING | SEALED | ERROR
  payload_json
  updated_at
  last_error

local_report_items
  client_uuid
  beverage_id
  quantity
  waste_quantity (solo cierre)
  note
```

### 6.2 Reglas

- El **borrador es local**; el servidor solo recibe reportes completos para sellar. Así se evita mantener estados a medias en la nube.
- `client_uuid` es la clave de idempotencia. Si la respuesta se pierde, reintentar devuelve el mismo reporte, no crea otro.
- El servidor valida que la fecha de negocio no sea futura y que no exista ya una apertura/cierre sellado para esa sucursal y día.
- Si el empleado intenta sellar un cierre sin apertura, el servidor responde `409 OPENING_REQUIRED` con un mensaje claro.
- La app muestra un badge **"Sin conexión · se enviará al recuperar señal"** y nunca finge que el reporte ya está en la nube.
- Las fotos de evidencia se suben antes del sello; si fallan, el reporte puede sellarse sin foto (con `evidence_status=missing`) o quedar en cola según la política de la sucursal.

### 6.3 Resolución de conflictos

| Caso | Respuesta |
|---|---|
| Mismo `client_uuid` reenviado | `200` con el reporte existente. |
| Ya existe apertura/cierre del día | `409 REPORT_ALREADY_SEALED`; se muestra quién y a qué hora. |
| La sesión expiró | `401`; la app refresca el token y reintenta automáticamente. |
| El catálogo cambió (bebida nueva) | El servidor rechaza ítems inactivos; la app refresca catálogo y pide revisión. |
| Reloj del dispositivo desfasado | La fecha de negocio la calcula el servidor con la zona de la sucursal. |

## 7. Seguridad, identidad y firma

### 7.1 Autenticación

- Contraseñas con **Argon2id** (`memoryCost=19456 KiB`, `timeCost=2`, `parallelism=1` como mínimo; calibrar).
- Access token JWT de 15 minutos; refresh token opaco de 30 días, rotativo y almacenado hasheado.
- Bloqueo progresivo tras intentos fallidos; rate limit por IP y por usuario.
- Sesiones vinculadas a `device_id`; el refresh token se revoca al cerrar sesión o al detectar reuso.
- En móvil, tokens en Keychain (iOS) / Keystore (Android) vía `expo-secure-store`; nunca en AsyncStorage.

### 7.2 Autorización

- Middleware `requireRole('EMPLOYEE')` / `requireRole('MANAGER')`.
- El empleado solo puede sellar reportes de una sucursal a la que está asignado.
- El jefe solo ve sucursales en `user_locations`.
- El `employee_id` **nunca** se acepta desde el body: se toma del JWT verificado (`request.user.id`).

### 7.3 Firma e inmutabilidad

Cada reporte sellado guarda:

| Campo | Contenido |
|---|---|
| `content_hash` | SHA-256 del JSON canónico (header + ítems ordenados por `beverage_id`). |
| `prev_hash` | `content_hash` del último reporte sellado de la sucursal (cadena). |
| `signature` | Ed25519 sobre `prev_hash + content_hash + employee_id + sealed_at`. |
| `signature_alg` | `Ed25519`. |
| `signing_key_id` | Versión de la clave, para rotación. |
| `sealed_at` | Timestamp del servidor. |
| `device_id` / `app_version` | Contexto del envío. |

- Triggers de PostgreSQL impiden `UPDATE`/`DELETE` del contenido cuando `status='SEALED'`.
- La única transición permitida es `SEALED → VOIDED`, y solo mediante un procedimiento controlado que registra al jefe, el motivo y deja el contenido original intacto. Un reporte anulado no participa en las comparaciones.
- El `employee_id` está vinculado por FK y por el payload firmado; el `audit_log` registra IP, user agent y actor.
- La verificación se puede repetir con la clave pública: `GET /internal/reports/:id/verify`.

> **Nota legal:** una firma del servidor prueba integridad y atribución al usuario autenticado, no prueba biométrica de quién estaba frente al estante. Para mayor no repudio se puede añadir en fase 2 una clave Ed25519 generada en el dispositivo y registrada por usuario, con atestación de hardware.

## 8. Consistencia e idempotencia

- **Sellado:** una transacción, bloqueo asesor por sucursal (`pg_advisory_xact_lock`) para serializar la cadena de hashes, luego `INSERT` del reporte y sus ítems, y `UPDATE` a `SEALED`.
- **Auditoría:** `shift_audits` tiene `UNIQUE(opening_report_id)`; las alertas tienen `UNIQUE(audit_id, beverage_id)`. Reejecutar no duplica.
- **Notificaciones:** `whatsapp_deliveries.dedupe_key` único por alerta y destinatario; `push_deliveries.dedupe_key` único por alerta/audit, destinatario y dispositivo.
- **Pedidos:** `Idempotency-Key` en la aprobación; una sugerencia solo puede generar una orden.
- **Outbox:** el evento se escribe en la misma transacción que el cambio de negocio; el worker usa `FOR UPDATE SKIP LOCKED` y reintentos con backoff.

## 9. Día de negocio y zonas horarias

- `locations.timezone` (IANA, por ejemplo `America/Mexico_City`).
- El backend calcula `business_date` con `now() AT TIME ZONE location.timezone` salvo que el cliente envíe una fecha explícita; aun así valida que no sea futura.
- Las comparaciones "ayer" y "jueves pasado" usan fechas de calendario de la sucursal, no `current_date` del servidor.
- Las notificaciones no se envían en horario restringido si son `CRITICAL`; las de severidad baja pueden agruparse.

## 10. Observabilidad

| Señal | Herramienta | Ejemplo |
|---|---|---|
| Trazas | OpenTelemetry | `seal-report → outbox → audit → whatsapp` con el mismo `trace_id`. |
| Logs | Cloud Logging JSON | `report.sealed`, `audit.mismatch`, `whatsapp.sent`, `whatsapp.failed`, `push.invalid_token`. |
| Errores | Sentry | Excepción con `report_id`, nunca con contraseña ni token. |
| Métricas | Cloud Monitoring | `whatsapp_delivery_seconds`, `outbox_pending`, `audit_mismatch_rate`, `seal_latency_ms`. |
| Alertas operativas | Cloud Monitoring | Outbox pendiente > 5 min, entregas WhatsApp `FAILED` > 1%, worker caído. |

## 11. Requisitos no funcionales

| Requisito | Objetivo |
|---|---|
| Sellado de reporte | p95 < 800 ms con 200 ítems. |
| Alerta tras sello | p95 < 10 s (típico 2–5 s). |
| Disponibilidad API | 99,9% mensual. |
| Pérdida de alertas | 0 en condiciones normales (outbox + reintentos). |
| Offline | Conteo y borrador 100% funcional sin red. |
| Seguridad | TLS 1.2+, contraseñas Argon2id, JWT corto, RBAC, cifrado en reposo. |
| Privacidad | Minimización de PII; retención configurable; borrado/anonimización por solicitud. |
| Accesibilidad | WCAG 2.1 AA en textos, contraste y tamaño táctil ≥ 44 pt. |

## 12. Estimación de infraestructura (orden de magnitud)

| Recurso | Configuración inicial | Costo aproximado/mes |
|---|---|---|
| Cloud Run API | 0–2 instancias, 512 MiB | USD 5–20 |
| Cloud Run Worker | 1 instancia mínima, 256 MiB | USD 8–15 |
| Cloud SQL PostgreSQL | 1 vCPU, 2 GB, 20 GB | USD 25–50 |
| Cloud Storage | < 5 GB fotos | USD 1–3 |
| FCM (complementario) | Ilimitado | USD 0 |
| WhatsApp Cloud API | Conversaciones de utilidad | USD 0–15 según volumen |
| Secret Manager / Scheduler / Logging | Bajo volumen | USD 2–10 |
| **Total** | | **USD 40–115** |

Supabase puede reducir el costo inicial, pero el worker de alertas sigue siendo necesario.

## 13. Alternativas evaluadas

| Alternativa | A favor | En contra | Veredicto |
|---|---|---|---|
| Firebase completo (Firestore + Functions) | Sincronización y push integrados | Reglas de inventario y agregaciones complejas; consistencia transaccional limitada para cuadres; vendor lock-in | No para el núcleo |
| Supabase + Edge Functions | PostgreSQL y auth listos | Límites de ejecución, menos control de workers y reintentos | Válido para MVP |
| API propia + PostgreSQL + WhatsApp | Control total, SQL, outbox, firma | Más infraestructura que mantener | **Recomendado** |
| Solo app local | Simple | Sin alertas inmediatas ni consolidación | No cumple requisitos |

## 14. Riesgos técnicos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Conteos mal capturados | Alertas falsas y desconfianza | Tolerancias, doble conteo en críticos, fotos de evidencia, historial de precisión. |
| Plantilla de WhatsApp rechazada | El jefe no recibe el canal crítico | Validar la plantilla antes del piloto; dry-run y prueba real; alerta in-app como respaldo. |
| Token de Meta vencido | Pérdida silenciosa | Token permanente, monitoreo de `FAILED`, rotación documentada. |
| FCM no entrega en algunos Android | El jefe no se entera | WhatsApp como canal principal; outbox + reintentos y banner in-app. |
| Reloj/fecha incorrecta | Reportes en el día equivocado | Fecha de negocio calculada en servidor. |
| Empleado reenvía por error | Duplicados | `client_uuid` único e idempotencia. |
| Jefe saturado de alertas | Ignora las notificaciones | Agrupar por auditoría, severidad y resumen; solo `CRITICAL` interrumpe. |
| Firma mal gestionada | Reportes no verificables | Clave en Secret Manager, rotación con `signing_key_id`, verificación automatizada. |
