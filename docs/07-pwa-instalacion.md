# 07 · PWA en iPhone, HTTPS y WhatsApp real

Esta guía explica cómo instalar la PWA de AlohaWin en el iPhone del dueño, cómo publicarla con HTTPS y cómo activar el envío real de alertas críticas por WhatsApp.

La PWA vive en [`app/`](../app/) y se sirve desde la misma API (`@fastify/static`) en `/`. La API queda en `/v1`, así que la app y el backend comparten origen: no hay CORS y el service worker puede controlar la página sin restricciones.

---

## 1. Qué incluye la PWA

| Pieza | Archivo | Función |
|---|---|---|
| Shell | [`app/index.html`](../app/index.html) | Pantallas de Inicio, Inventario, Alertas, Equipo y login. |
| Lógica | [`app/app.js`](../app/app.js) | Sesión con refresh, llamadas a `/v1`, formularios y render. |
| Estilos | [`app/styles.css`](../app/styles.css) + [`app/app.css`](../app/app.css) | Diseño aprobado del prototipo. |
| Manifest | [`app/manifest.webmanifest`](../app/manifest.webmanifest) | Nombre, íconos, `standalone` y atajos. |
| Service worker | [`app/sw.js`](../app/sw.js) | Shell offline y caché de assets. Nunca cachea `/v1`. |
| Íconos | [`app/icons/`](../app/icons/) | 192 px, 512 px, favicon y `apple-touch-icon`. |

**Qué puede hacer el Jefe desde la PWA**

- Ver el resumen del día, ventas estimadas, semáforo y más vendidas.
- Dar de alta, editar, desactivar y reactivar productos.
- Revisar alertas, pedir reconteo, resolver y descartar con nota.
- Crear usuarios, cambiar rol, sucursal, WhatsApp, contraseña y estado.
- Editar su perfil y ver el estado de las entregas de WhatsApp.
- Instalar la app en la pantalla de inicio y abrirla sin barra del navegador.

**Qué no hace todavía**

- La app de conteos del Empleado (apertura, entradas, cierre) aún no tiene interfaz propia. El backend y el sellado firmado ya existen.
- La PWA no envía notificaciones Web Push. El canal crítico es WhatsApp y no depende de que la app esté abierta.

---

## 2. Requisitos

| Requisito | Detalle |
|---|---|
| HTTPS | Obligatorio para instalar y para que funcione el service worker fuera de `localhost`. |
| iPhone | iOS 16.4 o superior es lo recomendado. El envío por WhatsApp funciona en cualquier iOS. |
| Navegador | **Safari** en iPhone. No abras la URL dentro de WhatsApp, Instagram o Facebook. |
| API | Fastify sirviendo la PWA y `/v1` en el mismo dominio. |
| PostgreSQL | 16, accesible desde la API. |
| WhatsApp | Cuenta de Meta Business, número verificado, token permanente y plantilla aprobada. |

> **Regla de iOS:** una web solo se puede instalar como app si se abre en Safari. Si el enlace se abre en el navegador interno de otra app, la opción *Añadir a pantalla de inicio* no aparece igual y el service worker no se registra.

---

## 3. Arranque local

```bash
# 1. Base de datos de desarrollo
docker start alohawin-pg

# 2. API + PWA
cd backend
npm install
npm run migrate
npm run seed
npm start
```

Abre **http://127.0.0.1:8080/**.

| Recurso | URL |
|---|---|
| PWA | `http://127.0.0.1:8080/` |
| API | `http://127.0.0.1:8080/v1` |
| Salud | `http://127.0.0.1:8080/health` |
| Salud de la base | `http://127.0.0.1:8080/health/db` |

`localhost` y `127.0.0.1` cuentan como contexto seguro, así que el service worker funciona en la computadora aunque no haya HTTPS.

Credenciales sembradas:

| Rol | Usuario | Contraseña |
|---|---|---|
| Jefe / dueño | `dueno` | `AlohaWin2026!` |
| Empleado | `empleado` | `Empleado2026!` |

Cámbialas antes de publicar. En producción el arranque falla si falta `JWT_SECRET`.

---

## 4. Instalar en el iPhone

### 4.1 Publicar con HTTPS

La PWA necesita una URL `https://…`. Opciones habituales:

| Opción | Cuándo usarla |
|---|---|
| **Túnel rápido de Cloudflare** (script incluido) | Probar en el iPhone hoy mismo, sin abrir puertos ni contratar hosting. |
| **Cloudflare Tunnel con nombre** | URL fija con tu dominio y sin exponer la PC a largo plazo. |
| **ngrok** | Prueba rápida desde la computadora; la URL cambia en cada sesión. |
| **Render / Fly.io / Railway** | Publicación sencilla de un contenedor con la API y PostgreSQL. |
| **Google Cloud Run + Cloud SQL** | Producción administrada, escalado y HTTPS automático. |
| **VPS con Caddy o Nginx** | Control total y dominio propio. |

La API ya sirve la PWA; no necesitas un servidor estático separado ni configurar CORS entre dominios.

### 4.1.1 Probar hoy con el túnel de Cloudflare

El repositorio incluye [`tools/start-tunnel.ps1`](../tools/start-tunnel.ps1), que descarga `cloudflared`, verifica la API y devuelve una URL HTTPS pública temporal.

```powershell
# Terminal 1: API + PWA
cd backend
npm start

# Terminal 2: túnel
.\tools\start-tunnel.ps1
```

Salida esperada:

```text
API OK: alohawin-api (http://127.0.0.1:8080/health)
==================================================================
  AlohaWin está en línea:
  https://palabra-palabra-palabra.trycloudflare.com
==================================================================
```

Abre esa URL en Safari en el iPhone y sigue los pasos de la sección 4.2.

> Si Windows bloquea el script por política de ejecución, usa:
> `powershell -ExecutionPolicy Bypass -File .\tools\start-tunnel.ps1`

| Punto | Detalle |
|---|---|
| Dependencia | La PC debe seguir encendida y la API corriendo. |
| URL | Cambia cada vez que reinicias el túnel; una PWA instalada deja de cargar datos. |
| Seguridad | Mientras el túnel esté activo, la URL es pública: usa una contraseña fuerte para el dueño. |
| Detener | `.\tools\start-tunnel.ps1 -Stop` |
| Red | Requiere salida a internet y el puerto 8080 libre. |
| Estabilidad | Es para probar, no para producción. Para una URL fija usa la sección 8. |

> Si la app ya estaba instalada con una URL anterior, deséchala y vuelve a añadirla desde la URL nueva. El service worker guarda el shell por origen, no entre dominios.

### 4.2 Pasos en Safari

1. Abre la URL en **Safari**.
2. Espera a que cargue la pantalla de login.
3. Toca el botón **Compartir** (cuadrado con flecha hacia arriba) en la barra inferior.
4. Desliza y elige **Añadir a pantalla de inicio**.
5. Confirma el nombre **AlohaWin** y toca **Añadir**.
6. Abre el ícono desde la pantalla de inicio. Debe abrirse sin la barra de Safari.
7. Inicia sesión con la cuenta del dueño (`dueno` o la cuenta real).

La propia app muestra una guía con estos pasos en **Instalar AlohaWin**, tanto en el login como en el aviso inferior.

### 4.3 Verificar que quedó instalada

| Comprobación | Resultado esperado |
|---|---|
| El ícono aparece en la pantalla de inicio | Sí, con el logo de AlohaWin. |
| Al abrir no se ve la barra de Safari | Sí, modo `standalone`. |
| La sesión sobrevive al cerrar y abrir | Sí, se guarda el refresh token en el almacenamiento local. |
| En modo avión la app abre | Sí, muestra el shell; los datos requieren red. |
| En **Mi cuenta** aparece la versión | `AlohaWin v1.1.0`. |

---

## 5. Service worker y caché

El service worker se registra al cargar la app y solo en contextos seguros (`https:` o `localhost`).

| Recurso | Estrategia |
|---|---|
| Navegación (`/`) | Red primero; si falla, usa el shell cacheado. |
| `index.html`, CSS, JS, manifest, íconos | Caché primero y actualización en segundo plano. |
| `/v1/*` y `/health*` | **Nunca** se cachean: los datos siempre vienen del servidor. |

Consecuencias prácticas:

- Si cambias archivos de `app/`, sube la versión de `CACHE_NAME` en [`app/sw.js`](../app/sw.js) (`alohawin-shell-v1.1.0`). Si no, algunos iPhone pueden seguir mostrando el shell anterior.
- Tras un despliegue, el usuario puede necesitar cerrar y abrir la app una vez para recibir la versión nueva.
- Si el service worker queda en mal estado durante una prueba, en Safari: **Ajustes → Safari → Avanzado → Datos de sitios web → Eliminar todos los datos**, o desinstala y vuelve a añadir la app.

---

## 6. WhatsApp Cloud API

### 6.1 Cómo funciona el canal

```text
Cierre del día anterior + apertura de hoy
        │
        ▼
Worker de auditoría detecta el descuadre
        │
        ├── INSERT discrepancy_alerts
        ├── INSERT notification_outbox (ALERTS_CREATED)
        └── INSERT whatsapp_deliveries (una por alerta y Jefe)
                 │
                 ▼
        Worker de WhatsApp (cada 5 s)
                 │
                 ├── Toma una entrega con FOR UPDATE SKIP LOCKED
                 ├── Envía plantilla aprobada a Meta
                 └── Marca SENT / reintenta con backoff / FAILED
```

Destinatarios:

- Usuarios con rol **MANAGER**.
- Activos.
- Asignados a la sucursal de la alerta.
- Con `whatsapp_alerts_enabled = true`.
- Con teléfono guardado en formato E.164.

Solo se envían alertas de severidad **HIGH** o **CRITICAL** por defecto (`WHATSAPP_MIN_SEVERITY=HIGH`). Las demás quedan en la bandeja de la app.

La entrega es idempotente por `dedupe_key = WA:{alertId}:{recipientId}`: si el worker se reintenta, no duplica el mensaje.

### 6.2 Crear la app en Meta

1. Entra a **Meta for Developers** y crea una app de tipo **Business**.
2. Agrega el producto **WhatsApp**.
3. Vincula tu **Meta Business Account**.
4. Registra y verifica el número de teléfono del negocio. Debe ser un número que no esté en uso con la app normal de WhatsApp.
5. En **WhatsApp → API Setup**, copia el **Phone Number ID**.
6. Crea un **System User** en Business Settings y genera un **token permanente** con permisos de `whatsapp_business_messaging` y `whatsapp_business_management`.
7. Guarda el token en un gestor de secretos. No lo escribas en el repositorio.
8. Agrega el número del dueño como destinatario de prueba mientras la app esté en modo desarrollo.

### 6.3 Crear la plantilla

La API inicia la conversación con una **plantilla aprobada**; no se puede enviar texto libre a un número que no escribió primero.

| Campo | Valor |
|---|---|
| Nombre | `alohawin_alerta_descuadre` |
| Idioma | `es_MX` |
| Categoría | **Utility** |
| Variables | 5, en este orden |

Cuerpo sugerido:

```text
AlohaWin: {{1}} reporta un descuadre en {{2}}. {{3}}
Severidad: {{4}}. Fecha: {{5}}.
Revisa la app para el detalle y para resolver la alerta.
```

Orden exacto de las variables que envía el backend:

| # | Variable | Ejemplo |
|---|---|---|
| 1 | Sucursal | `Almacén Centro` |
| 2 | Bebida | `Coca-Cola 600 ml` |
| 3 | Mensaje | `Faltan 5 unidades…` |
| 4 | Severidad | `Crítica` |
| 5 | Fecha de negocio | `2026-11-14` |

La plantilla debe tener **exactamente cinco variables**. Si Meta la aprueba con otro orden o con variables extra, los mensajes se rechazan o llegan mal.

### 6.4 Configurar el backend

Edita `backend/.env`:

```env
WHATSAPP_ENABLED=true
WHATSAPP_DRY_RUN=false
WHATSAPP_PHONE_NUMBER_ID=1234567890
WHATSAPP_ACCESS_TOKEN=EAAG...
WHATSAPP_TEMPLATE_NAME=alohawin_alerta_descuadre
WHATSAPP_TEMPLATE_LANGUAGE=es_MX
WHATSAPP_API_VERSION=v21.0
WHATSAPP_MIN_SEVERITY=HIGH
WHATSAPP_DEFAULT_COUNTRY_CODE=52
```

Reinicia la API. El arranque muestra:

```text
workers: true
whatsappDryRun: false
```

Si `WHATSAPP_DRY_RUN=true`, las entregas se registran como `SENT` con un id `dry-run-…` sin llamar a Meta. Es el modo seguro para desarrollo y pruebas.

### 6.5 Registrar el WhatsApp del dueño

En la PWA:

1. Entra con la cuenta del Jefe.
2. Toca el avatar → **Mi cuenta**.
3. Escribe el número con lada internacional, por ejemplo `+52 55 1234 5678` o `+5215512345678`.
4. Deja activo **Recibir alertas críticas por WhatsApp**.
5. Guarda.

El backend normaliza el número a E.164. Si escribes 10 dígitos, asume México (`+52`). Para otros países usa el signo `+` y la lada completa.

### 6.6 Revisar el estado del canal

**Mi cuenta → Estado de WhatsApp** muestra:

- Canal activo o apagado.
- Modo prueba o real.
- Credenciales completas o faltantes.
- Severidad mínima.
- Plantilla e idioma.
- En cola, enviados, fallidos y omitidos.
- Últimos 20 envíos con teléfono, fecha, severidad y estado.

También puedes consultarlo con la API:

```http
GET /v1/whatsapp/status
Authorization: Bearer <accessToken del Jefe>
```

### 6.7 Probar una alerta real

Un descuadre necesita **cierre de ayer** y **apertura de hoy**. Abrir y cerrar el mismo día no genera descuadre.

Flujo mínimo:

1. Con el usuario Empleado, sella un `CLOSING` con fecha de ayer y una cantidad.
2. Con el mismo Empleado, sella un `OPENING` con fecha de hoy y una cantidad menor.
3. El worker de auditoría crea la alerta y encola el WhatsApp.
4. El worker de WhatsApp envía la plantilla al Jefe.
5. Confirma que el mensaje llega al iPhone con la app cerrada o el teléfono bloqueado.

Ejemplo de sellado (requiere un `accessToken` de Empleado y un `beverageId` real):

```bash
curl -X POST https://tu-dominio/v1/reports/seal \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "clientUuid": "8b4c2f7e-1111-4222-8333-944455556666",
    "type": "CLOSING",
    "locationId": "00000000-0000-0000-0000-000000000001",
    "businessDate": "2026-11-13",
    "deviceId": "iphone-dueno",
    "appVersion": "1.1.0",
    "items": [
      { "beverageId": "30000000-0000-0000-0000-000000000001", "quantity": 40 }
    ]
  }'
```

Repite con `"type": "OPENING"`, la fecha de hoy, otro `clientUuid` y `"quantity": 35`. La diferencia de 5 unidades sobre 40 es 12,5 %, así que la severidad será `CRITICAL`.

> En desarrollo, la clave de firma es efímera. Las firmas dejan de verificar al reiniciar la API, pero las alertas y los envíos siguen funcionando.

### 6.8 Prueba automatizada

```bash
cd backend
npm test
```

La prueba **«las alertas críticas se encolan y envían por WhatsApp (dry run)»** verifica el flujo completo: sello → auditoría → alerta → `whatsapp_deliveries` → worker → estado `SENT`.

---

## 7. Limitaciones y decisiones de iOS

| Tema | Realidad | Decisión en AlohaWin |
|---|---|---|
| Web Push | Requiere iOS 16.4+, PWA instalada y permiso del usuario. | No es el canal crítico. |
| App cerrada | Web Push y service worker no garantizan entrega. | WhatsApp llega por la app de WhatsApp, no por la PWA. |
| Instalación | Solo desde Safari y con HTTPS. | Guía in-app con pasos concretos. |
| Almacenamiento | Safari puede borrar datos de sitios poco usados. | La sesión se recupera con login; no se guardan datos críticos solo en el teléfono. |
| Notificaciones | El usuario puede silenciar WhatsApp o el contacto. | El Jefe debe mantener el número y las notificaciones activas. |
| Cámara/archivos | La PWA actual no sube fotos. | Fase 2: evidencia de conteos. |
| Offline | Solo se cachea el shell, no los datos. | Los datos siempre vienen de la API; sin red se muestra el último render y un aviso. |

**Por qué WhatsApp y no solo push:** una plantilla de WhatsApp es un mensaje de negocio que Meta entrega aunque la PWA esté cerrada, el teléfono bloqueado o el usuario no haya abierto la app en días. No depende del service worker ni del permiso de notificaciones del navegador.

---

## 8. Despliegue en producción

### 8.1 Variables mínimas

```env
NODE_ENV=production
PORT=8080
HOST=0.0.0.0
DATABASE_URL=postgres://usuario:clave@host:5432/alohawin
DATABASE_SSL=true
JWT_SECRET=<32+ caracteres aleatorios>
SIGNING_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
SIGNING_KEY_ID=2026-11
CORS_ORIGIN=https://tu-dominio
TRUST_PROXY=true
WORKERS_ENABLED=true
WHATSAPP_ENABLED=true
WHATSAPP_DRY_RUN=false
WHATSAPP_PHONE_NUMBER_ID=...
WHATSAPP_ACCESS_TOKEN=...
WHATSAPP_TEMPLATE_NAME=alohawin_alerta_descuadre
WHATSAPP_TEMPLATE_LANGUAGE=es_MX
WHATSAPP_MIN_SEVERITY=HIGH
```

Notas:

- **HTTPS:** termina TLS en el proxy o en la plataforma. Con `TRUST_PROXY=true` la API respeta `X-Forwarded-Proto`.
- **Secretos:** usa Secret Manager, variables del proveedor o un `.env` fuera del repositorio. Nunca subas el token de Meta.
- **Firma:** en producción `SIGNING_PRIVATE_KEY_PEM` es obligatoria. Sin ella la API no arranca.
- **Workers:** el worker de outbox y el de WhatsApp corren dentro del proceso de la API. Si despliegas **varias réplicas**, deja `WORKERS_ENABLED=true` en una sola o agrega un bloqueo de líder; si no, varias réplicas competirán por la cola (el `SKIP LOCKED` evita duplicados, pero multiplica el consumo).
- **PWA_DIR:** solo si la carpeta `app/` no queda junto al backend. Por defecto la API resuelve `../../app` desde `backend/src`.
- **Migraciones:** ejecuta `npm run migrate` antes de arrancar la versión nueva. `schema/schema.sql` es la línea base y las migraciones son idempotentes.
- **Backups:** programa respaldos de PostgreSQL y prueba una restauración antes del piloto.

### 8.2 Verificación después de publicar

| Prueba | Cómo |
|---|---|
| La PWA carga por HTTPS | Abre `/` y confirma que no hay errores de consola. |
| El manifest es válido | DevTools → Application → Manifest; sin errores de íconos. |
| El service worker controla la página | DevTools → Application → Service Workers. |
| La API responde | `GET /health` y `GET /health/db`. |
| El login funciona | Entra con la cuenta del dueño. |
| El refresh funciona | Recarga la página; la sesión debe seguir activa. |
| WhatsApp está configurado | **Mi cuenta → Estado de WhatsApp** debe decir *Real* y *Credenciales listas*. |
| Llega una alerta real | Genera un descuadre y confirma el mensaje en el iPhone. |

### 8.3 Checklist antes de entregar el iPhone

- [ ] HTTPS activo y certificado válido.
- [ ] `JWT_SECRET` y `SIGNING_PRIVATE_KEY_PEM` configurados.
- [ ] Contraseña del dueño cambiada; usuarios de prueba desactivados.
- [ ] Sucursal, zona horaria y catálogo reales cargados.
- [ ] WhatsApp del dueño guardado y alertas activadas.
- [ ] Plantilla aprobada y `WHATSAPP_DRY_RUN=false`.
- [ ] Alerta de prueba recibida con la app cerrada.
- [ ] PWA añadida a la pantalla de inicio y abierta en modo `standalone`.
- [ ] Backup de la base y plan de restauración probados.

### 8.4 Despliegue con Docker y Render

El repositorio incluye todo lo necesario para publicar con una URL fija:

| Archivo | Función |
|---|---|
| [`Dockerfile`](../Dockerfile) | Imagen única con API, PWA, workers y migraciones. |
| [`.dockerignore`](../.dockerignore) | Excluye `node_modules`, tests, docs y `tools`. |
| [`render.yaml`](../render.yaml) | Blueprint de Render: servicio web + PostgreSQL. |

**Probar la imagen en la computadora**

```bash
docker build -t alohawin:local .
```

La imagen corre en `NODE_ENV=production`, así que exige `JWT_SECRET` y `SIGNING_PRIVATE_KEY_PEM`. Genera la clave con:

```bash
node -e "const{generateKeyPairSync}=require('crypto');process.stdout.write(generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'}))"
```

En PowerShell, la variable de entorno debe llevar la clave en una sola línea con `\n` literales. El backend los convierte en saltos de línea:

```powershell
docker build -t alohawin:local .

docker run --rm -p 8090:8080 `
  -e DATABASE_URL="postgres://postgres:alohawin@host.docker.internal:55432/alohawin" `
  -e JWT_SECRET="<64 caracteres aleatorios>" `
  -e SIGNING_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n" `
  -e WHATSAPP_DRY_RUN=true `
  alohawin:local
```

Abre `http://127.0.0.1:8090/`. El contenedor aplica las migraciones al arrancar y sirve la PWA y `/v1` en el mismo origen.

**Publicar en Render**

1. Sube el proyecto a un repositorio de GitHub. Render despliega desde Git, no desde la carpeta local.
2. En Render: **New → Blueprint** y elige el repositorio. Render lee `render.yaml`.
3. Define los secretos que el blueprint deja vacíos:
   - `SIGNING_PRIVATE_KEY_PEM`: la clave generada arriba, con `\n` literales.
   - `WHATSAPP_PHONE_NUMBER_ID` y `WHATSAPP_ACCESS_TOKEN` cuando tengas Meta.
   - `JWT_SECRET` se genera automáticamente.
4. Espera el primer deploy; las migraciones corren solas.
5. Abre la **Shell** del servicio y crea el primer Jefe:
   ```bash
   cd backend && npm run seed
   ```
6. Entra a la URL `https://alohawin.onrender.com`, inicia sesión con `dueno`, cambia la contraseña y registra el WhatsApp del dueño.
7. Cuando Meta esté listo, cambia `WHATSAPP_DRY_RUN=false` y redespliega.

**Límites que debes conocer**

| Tema | Implicación |
|---|---|
| Plan `free` | El servicio se duerme por inactividad y los workers dejan de procesar la cola. Para alertas reales usa `starter` o superior. |
| Base `free` de Render | Caduca a los 30 días. Para el piloto usa una base de pago o un PostgreSQL externo. |
| Réplicas | Deja una sola instancia con `WORKERS_ENABLED=true` hasta implementar un bloqueo de líder. |
| Health check | Render usa `/health`; la base se comprueba con `/health/db`. |
| Migraciones | Se ejecutan en cada arranque; son idempotentes. Si prefieres un job separado, quita `npm run migrate` del `CMD`. |

> El blueprint usa `plan: free` para que puedas validar el despliegue sin costo. Cambia el plan en Render antes de usarlo con alertas reales.

---

## 9. Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| No aparece *Añadir a pantalla de inicio* | La página se abrió fuera de Safari o por HTTP. | Abre la URL en Safari con HTTPS. |
| La app abre con barra de Safari | Se abrió desde un marcador, no desde el ícono. | Ábrela desde el ícono de la pantalla de inicio. |
| El service worker no se registra | Contexto no seguro o Safari con datos bloqueados. | Usa HTTPS o `localhost`; revisa Ajustes de Safari. |
| La app muestra una versión vieja | Caché del shell anterior. | Sube `CACHE_NAME` en `sw.js`, redespliega y reabre la app. |
| «No se pudo conectar con el servidor» | API caída, URL equivocada o sin red. | Revisa `/health`, la URL de la API y la conexión del iPhone. |
| La sesión expira muy rápido | `ACCESS_TOKEN_TTL_SECONDS` bajo o refresh revocado. | Revisa la configuración y vuelve a iniciar sesión. |
| No llega el WhatsApp | Canal apagado, modo prueba, sin teléfono, sin plantilla o severidad baja. | Revisa **Estado de WhatsApp**, el teléfono del Jefe y `WHATSAPP_MIN_SEVERITY`. |
| Meta responde error 132000 | La cantidad de variables no coincide con la plantilla. | Corrige la plantilla o el orden de las cinco variables. |
| Meta responde error 131047 | Se intentó escribir fuera de la ventana de 24 h sin plantilla. | Usa siempre la plantilla aprobada para iniciar la conversación. |
| Meta responde error 190 | Token vencido o inválido. | Genera un token permanente nuevo y reinicia la API. |
| Los envíos quedan en `FAILED` | Se agotaron los 5 intentos con backoff. | Revisa `last_error` en **Estado de WhatsApp** y la configuración de Meta. |
| El número se guarda mal | Falta lada internacional o hay caracteres raros. | Usa `+52…` completo; el backend normaliza a E.164. |
| El Jefe no recibe porque no está asignado | El usuario no tiene la sucursal de la alerta. | Edita el usuario y asigna la sucursal correcta. |

---

## 10. Referencias

- [`README.md`](../README.md) — arranque rápido y estado del proyecto.
- [`docs/04-auditoria-notificaciones.md`](04-auditoria-notificaciones.md) — algoritmo, severidad, outbox y canales.
- [`docs/05-modulos-api.md`](05-modulos-api.md) — endpoints, RBAC y contratos.
- [`backend/.env.example`](../backend/.env.example) — todas las variables de entorno.
- [`backend/src/modules/notifications/whatsapp.ts`](../backend/src/modules/notifications/whatsapp.ts) — plantilla, destinatarios y encolado.
- [`backend/src/modules/notifications/whatsapp-worker.ts`](../backend/src/modules/notifications/whatsapp-worker.ts) — reintentos y estados.
- [`schema/migrations/001_whatsapp_notifications.sql`](../schema/migrations/001_whatsapp_notifications.sql) — tabla `whatsapp_deliveries` y triggers.
