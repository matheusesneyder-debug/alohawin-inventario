# 07 · PWA local, red del local y WhatsApp directo

Esta guía explica cómo poner AlohaWin a funcionar en el local sin nube: la computadora central ejecuta la API y PostgreSQL, los empleados cargan sus conteos desde el celular por la red local, el gerente revisa los reportes con fecha y sello, y cualquier autor del inventario puede enviar el reporte por WhatsApp con el texto ya escrito.

La PWA vive en [`app/`](../app/) y se sirve desde la misma API (`@fastify/static`) en `/`. La API queda en `/v1`: app y backend comparten origen, no hay CORS y el service worker puede controlar la página cuando el contexto es seguro.

---

## 1. Qué incluye la PWA (v1.2.0)

| Pieza | Archivo | Función |
|---|---|---|
| Shell | [`app/index.html`](../app/index.html) | Login, pantallas por rol, navegación inferior y hojas de detalle. |
| Lógica | [`app/app.js`](../app/app.js) | Sesión con refresh, llamadas a `/v1`, conteos, reportes, WhatsApp y administración. |
| Estilos | [`app/styles.css`](../app/styles.css) + [`app/app.css`](../app/app.css) | Diseño aprobado del prototipo y estilos de conteo/reportes. |
| Manifest | [`app/manifest.webmanifest`](../app/manifest.webmanifest) | Nombre, íconos, `standalone` y atajos a Conteo, Reportes y Alertas. |
| Service worker | [`app/sw.js`](../app/sw.js) | Shell offline y caché de assets (`alohawin-shell-v1.2.0`). Nunca cachea `/v1`. |
| Íconos | [`app/icons/`](../app/icons/) | 192 px, 512 px, favicon y `apple-touch-icon`. |

### Empleado (`EMPLOYEE`)

- **Conteo**: estado de la jornada (apertura lista/pendiente, entradas del día, cierre) y botones para registrar:
  - **Apertura**: stock al iniciar el día. Solo una apertura sellada por sucursal y fecha.
  - **Entrada**: mercancía que llega, con proveedor, factura/remisión y notas opcionales. Puede haber varias al día.
  - **Cierre**: stock al cerrar, con merma opcional por producto. Se habilita cuando existe la apertura del día.
- Cada conteo se envía a la API con `POST /v1/reports/seal`; el servidor lo firma (Ed25519) y lo guarda con fecha, empleado y sucursal. **El envío al servidor es obligatorio**; el reporte solo existe cuando queda sellado.
- **Mis envíos**: lista de sus propios reportes (Hoy / 7 días / Todos), detalle y botón de WhatsApp.
- **Mi cuenta**: edita su nombre y teléfono, cambia su contraseña y cierra sesión. No ve el estado del canal de WhatsApp del gerente.

### Gerente / Jefe (`MANAGER`)

- **Inicio**: resumen del día, ventas estimadas, semáforo y más vendidas.
- **Inventario**: alta, edición, desactivación y reactivación de productos.
- **Reportes**: todos los reportes recibidos, agrupados por fecha (Hoy / 7 días / Todos), con empleado, tipo, unidades y detalle.
- **Alertas**: bandeja de alertas, reconteo, resolver y descartar.
- **Equipo**: creación y edición de usuarios, roles, sucursales, teléfono y contraseña.
- En el detalle de un reporte puede **Verificar sello**, **Abrir WhatsApp** (si hay número configurado) y **Copiar texto**.
- El gerente **no registra conteos**: solo el rol `EMPLOYEE` puede sellar reportes.

### Envío por WhatsApp (sin Meta Cloud API)

- Cualquier usuario que hizo el inventario puede abrir el detalle del reporte y tocar **Abrir WhatsApp de {gerente}**.
- El enlace usa `https://wa.me/<solo dígitos>?text=<texto codificado>`: abre WhatsApp (app o Web) con el chat del gerente y el mensaje ya escrito. El usuario solo pulsa **Enviar**.
- El destinatario es el **gerente activo con teléfono configurado** en su usuario (**Mi cuenta → WhatsApp del gerente**). Para el empleado, la API solo devuelve gerentes asignados a su sucursal; si hay varios con teléfono, la app muestra un selector.
- No requiere token, plantilla ni cuenta de Meta Business. La tabla `whatsapp_deliveries` y el worker de Meta quedan en standby por si algún día se activan alertas automáticas por Cloud API.
- El reporte **siempre** queda guardado en el servidor aunque no se envíe por WhatsApp; el envío por WhatsApp es un paso adicional desde el celular.

---

## 2. Requisitos del modo local

| Requisito | Detalle |
|---|---|
| Computadora central | Debe permanecer encendida con la API corriendo y PostgreSQL disponible mientras los empleados usan la app. |
| Red | La PC y los celulares deben estar en la **misma red local** (mismo router/Wi-Fi). No se necesita internet para registrar conteos; sí para abrir WhatsApp en el celular. |
| Node.js | 20 o superior; el arranque usa `npm start` dentro de `backend/`. |
| PostgreSQL | 16. En desarrollo se usa el contenedor Docker `alohawin-pg` en el puerto `55432`. |
| Puerto | `8080/TCP` accesible desde los celulares. El servidor escucha en `0.0.0.0` por defecto (`HOST=0.0.0.0`). |
| Navegador | Chrome/Edge en la PC; Safari/Chrome en los celulares. |
| Teléfono del gerente | Guardado con lada internacional en **Mi cuenta** (ej. `+52 55 1234 5678`). El backend lo normaliza a E.164. |

> **Regla de instalación PWA:** el service worker y la instalación como app solo funcionan en **HTTPS** o en `localhost`/`127.0.0.1`. En la computadora central se instala en `http://127.0.0.1:8080`. En los celulares, `http://<IP-LAN>:8080` funciona en el navegador para contar, pero **no** registra service worker ni se instala como PWA; para instalarla en un iPhone/Android hay que usar HTTPS (ver sección 6).

---

## 3. Arranque local paso a paso

```bash
# 1. Base de datos de desarrollo (Docker)
docker start alohawin-pg

# 2. API + PWA en el mismo origen
cd backend
npm install
npm run migrate
npm run seed
npm start
```

La API y la PWA quedan en:

| Recurso | URL en la PC | URL en el celular (ejemplo) |
|---|---|---|
| PWA | `http://127.0.0.1:8080/` | `http://192.168.1.50:8080/` |
| API | `http://127.0.0.1:8080/v1` | `http://192.168.1.50:8080/v1` |
| Salud | `http://127.0.0.1:8080/health` | `http://192.168.1.50:8080/health` |
| Salud de la base | `http://127.0.0.1:8080/health/db` | `http://192.168.1.50:8080/health/db` |

### 3.1 Obtener la IP local de la PC

En Windows, en una terminal:

```powershell
ipconfig
```

Busca el adaptador de red activo (Wi-Fi o Ethernet) y toma la **Dirección IPv4**, por ejemplo `192.168.1.50`. Esa es la IP que escriben los celulares. Si la PC cambia de red o de router, la IP puede cambiar; revisa `ipconfig` de nuevo.

### 3.2 Permitir el acceso desde los celulares

La primera vez, Windows Defender Firewall puede pedir permiso para Node.js: acepta redes **privadas**. Si no aparece el aviso o los celulares no conectan, crea la regla desde PowerShell como administrador:

```powershell
New-NetFirewallRule -DisplayName "AlohaWin 8080" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow -Profile Private
```

Prueba desde el celular: abre `http://<IP-LAN>:8080/health`. Debe responder `{"status":"ok",...}`. Si no responde, revisa que ambos equipos estén en la misma red, que la IP sea la correcta y que la API siga corriendo.

### 3.3 Credenciales sembradas de desarrollo

| Rol | Usuario | Contraseña |
|---|---|---|
| Jefe / dueño | `dueno` | `AlohaWin2026!` |
| Empleado | `empleado` | `Empleado2026!` |

> **Antes de uso real:** cambia las contraseñas, desactiva las cuentas de prueba y crea usuarios reales desde **Equipo**. Configura también secretos persistentes (sección 7.1).

---

## 4. Flujo diario del local

### 4.1 Preparar al gerente

1. Entra en la PC con `dueno` (o la cuenta real del gerente) en `http://127.0.0.1:8080/`.
2. Toca el avatar → **Mi cuenta**.
3. En **WhatsApp del gerente** escribe el número con lada internacional, por ejemplo `+52 55 1234 5678`.
4. Guarda. Ese número será el destinatario de los botones de WhatsApp de los empleados.

### 4.2 Empleado desde el celular

1. Abre `http://<IP-LAN>:8080/` en el navegador del celular e inicia sesión con su usuario.
2. En **Conteo**, toca **Iniciar apertura**, escribe las cantidades de los productos contados y toca **Sellar apertura**.
3. Para mercancía que llega, toca **Registrar entrada**, captura cantidades, proveedor y factura/remisión si aplica, y sella.
4. Al terminar el turno, con la apertura ya registrada, toca **Iniciar cierre**, captura cantidades y merma por producto, y sella.
5. Al sellar se abre el detalle con el aviso **Reporte sellado y guardado en el servidor**.
6. Toca **Abrir WhatsApp de {gerente}**. Se abre WhatsApp con el mensaje ya escrito; pulsa **Enviar**.
7. En **Mis envíos** puede consultar sus reportes por fecha y volver a abrir el detalle o el botón de WhatsApp.

El texto de WhatsApp incluye: sucursal, fecha de negocio, tipo de conteo, empleado, fecha/hora de sellado, folio, lista de productos con cantidad y merma, total de unidades, merma total, factura/remisión, notas y el sello corto.

### 4.3 Gerente revisando reportes

1. En la PC o en su celular, inicia sesión como gerente.
2. Abre la pestaña **Reportes**.
3. Filtra por **Hoy**, **7 días** o **Todos**; los reportes se agrupan por fecha de negocio.
4. Toca un reporte para ver productos, cantidades, merma, notas, sello y empleado.
5. Toca **Verificar sello** para comprobar hash y firma Ed25519.
6. Puede tocar **Abrir WhatsApp de {gerente}** o **Copiar texto** si quiere reenviar el resumen.

---

## 5. WhatsApp directo (`wa.me`)

### 5.1 Cómo se arma el enlace

```text
https://wa.me/<telefono-solo-digitos>?text=<mensaje-codificado>
```

- El teléfono sale de `users.phone` del gerente (E.164) y se envían solo los dígitos: `+5215512345678` → `5215512345678`.
- El texto se arma en la PWA con el detalle completo del reporte y se codifica con `encodeURIComponent`.
- Si el gerente tiene configurado su número, la PWA lo muestra en **Mi cuenta**; los empleados lo reciben desde `GET /v1/whatsapp/recipients` (solo gerentes activos de su sucursal).
- Si no hay ningún gerente con teléfono, el detalle muestra un aviso para que el gerente lo configure en **Mi cuenta**; el reporte sigue sellado y disponible.

### 5.2 Consideraciones prácticas

- En el celular, WhatsApp debe estar instalado e iniciado sesión con el mismo número del empleado; `wa.me` abre la app o WhatsApp Web según el dispositivo.
- El mensaje no se envía solo: se abre la conversación con el texto escrito y la persona pulsa **Enviar**. Así se cumple con el flujo de WhatsApp sin API oficial.
- En la PC, `wa.me` abre WhatsApp Web/escritorio si está disponible.
- El envío por WhatsApp no modifica el reporte ni registra la entrega en `whatsapp_deliveries`; esa cola/worker es solo para las alertas automáticas de Cloud API (sección 8, opcional).

### 5.3 Alertas automáticas por WhatsApp (opcional / standby)

Las alertas de descuadre (apertura de hoy vs. cierre de ayer) se crean en la bandeja de la PWA. El envío automático por **WhatsApp Cloud API** requiere credenciales de Meta y sigue en modo prueba (`WHATSAPP_DRY_RUN=true`): encola y marca entregas como `SENT` sin llamar a Meta. No es necesario para el flujo de conteo + reporte por WhatsApp directo.

Para activarlo algún día, consulta la sección 8 de esta guía y [`docs/04-auditoria-notificaciones.md`](04-auditoria-notificaciones.md).

---

## 6. Instalar la PWA

### 6.1 En la computadora central (recomendado)

1. Abre `http://127.0.0.1:8080/` en Chrome o Edge.
2. En la barra de direcciones toca el ícono **Instalar** (o menú → **Instalar AlohaWin**).
3. En Chrome/Edge también aparece el aviso **Instala AlohaWin** dentro de la app; toca **Instalar**.
4. Se abre en ventana propia sin barra del navegador. Al ser `localhost`, el service worker sí se registra y el shell queda en caché.

Verificación:

| Comprobación | Resultado esperado |
|---|---|
| Ícono en el escritorio/menú Inicio | Sí, con el logo de AlohaWin. |
| Abre sin barra del navegador | Sí, modo `standalone`. |
| En **Mi cuenta** aparece la versión | `AlohaWin v1.2.0`. |
| Tras recargar mantiene la sesión | Sí, guarda el refresh token en `localStorage`. |
| Sin conexión a la API abre el shell | Sí; los datos requieren la API local. |

### 6.2 En el iPhone o Android por la red local

Con `http://<IP-LAN>:8080` la app **funciona en el navegador** (login, conteos, Mis envíos, Reportes, WhatsApp), pero el navegador no la considera contexto seguro: no se registra service worker y **no aparece la opción de instalarla como app**. Para uso diario en el local esto suele ser suficiente: el empleado puede guardar la URL como favorito o acceso directo.

Si necesitas instalarla como PWA en los celulares, usa HTTPS:

1. En la PC, con la API corriendo en `http://127.0.0.1:8080`, abre otra terminal y ejecuta:

```powershell
.\tools\start-tunnel.ps1
```

2. Copia la URL `https://….trycloudflare.com` que muestra el script.
3. En el iPhone, abre esa URL en **Safari** (no dentro de WhatsApp/Instagram/Facebook).
4. Toca **Compartir → Añadir a pantalla de inicio → Añadir**.
5. Abre el ícono **AlohaWin** desde la pantalla de inicio e inicia sesión.

> La URL del túnel cambia cada vez que reinicias el script y requiere que la PC tenga internet y la API encendida. Para una URL fija se necesitaría un túnel con dominio propio o publicar la app en un servidor (sección 9). Si el portal del router lo permite, también puedes servir la API local con un certificado HTTPS propio y confiable, pero el túnel es la vía más simple.

---

## 7. Uso real: secretos, sello y estabilidad

### 7.1 Secretos persistentes

Sin configuración, la API de desarrollo usa un `JWT_SECRET` por defecto y genera una clave Ed25519 efímera al arrancar. Con una clave efímera, **los reportes sellados antes de reiniciar dejan de verificar** en *Verificar sello* después de reiniciar la API (el reporte sigue guardado, pero la firma ya no corresponde a la clave pública actual). Para uso real:

1. Genera una clave Ed25519 en una sola línea:

```bash
node -e "const{generateKeyPairSync}=require('crypto');process.stdout.write(generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'}).replace(/\n/g,'\\n'))"
```

2. Crea `backend/.env` (está en `.gitignore`, no se sube al repositorio) a partir de `backend/.env.example` y configura:

```env
NODE_ENV=development
PORT=8080
HOST=0.0.0.0
DATABASE_URL=postgres://postgres:alohawin@127.0.0.1:55432/alohawin
DATABASE_SSL=false
JWT_SECRET=<64 caracteres aleatorios>
SIGNING_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
SIGNING_KEY_ID=local-2026-12
WHATSAPP_DRY_RUN=true
```

3. Reinicia la API (`npm start`). A partir de ahí las firmas sobreviven reinicios.

> No uses `NODE_ENV=production` en la PC local salvo que también configures `DATABASE_SSL=true` y entiendas los avisos de arranque; con `development` y secretos propios es suficiente para el local.

### 7.2 Seguridad básica antes de operar

- Cambia las contraseñas de `dueno` y `empleado`; desactiva usuarios de prueba.
- Crea usuarios reales desde **Equipo** y asigna solo su sucursal.
- No expongas el puerto `8080` a internet sin HTTPS y contraseñas fuertes.
- Mantén la PC central actualizada y con respaldo periódico de PostgreSQL.

### 7.3 Respaldo de PostgreSQL

Ejemplo con el contenedor Docker de desarrollo:

```powershell
docker exec alohawin-pg pg_dump -U postgres -d alohawin -F c -f /tmp/alohawin.backup
docker cp alohawin-pg:/tmp/alohawin.backup .\alohawin-backup.dump
```

Para restaurar (con cuidado, en una base existente o nueva):

```powershell
docker cp .\alohawin-backup.dump alohawin-pg:/tmp/alohawin.backup
docker exec alohawin-pg pg_restore -U postgres -d alohawin --clean --if-exists /tmp/alohawin.backup
```

### 7.4 Que la API siga disponible

`npm start` deja la API en primer plano: si cierras esa terminal o se apaga la PC, los celulares dejan de sincronizar. Para operación diaria, deja la terminal abierta (minimizada) y evita que Windows suspenda la PC. Si quieres que arranque sola al iniciar sesión, crea un acceso directo a una terminal que ejecute `cd backend && npm start`, o usa el `Dockerfile` con una política de reinicio.

---

## 8. Service worker y caché

El service worker se registra al cargar la app, solo en contextos seguros (`https:` o `localhost`/`127.0.0.1`).

| Recurso | Estrategia |
|---|---|
| Navegación (`/`) | Red primero; si falla, usa el shell cacheado. |
| `index.html`, CSS, JS, manifest, íconos | Caché primero y actualización en segundo plano (stale-while-revalidate). |
| `/v1/*` y `/health*` | **Nunca** se cachean: los datos siempre vienen del servidor. |

Consecuencias prácticas:

- Si cambias archivos de `app/`, sube `CACHE_NAME` en [`app/sw.js`](../app/sw.js) (`alohawin-shell-v1.2.0`) para forzar la limpieza de la caché anterior. Aunque el SW actualiza en segundo plano, subir la versión evita mezclar archivos viejos y nuevos.
- Tras un despliegue, cierra y abre la app una vez (o recarga dos veces) para recibir la versión nueva.
- En la PC, si el service worker queda en mal estado durante una prueba: DevTools → Application → Service Workers → Unregister, o borra datos del sitio.
- En el celular por `http://<IP-LAN>` no hay service worker; siempre carga del servidor local. Si no hay red local, no hay app.

---

## 9. Opcional: HTTPS con túnel y despliegue en la nube

### 9.1 Túnel rápido de Cloudflare

El repositorio incluye [`tools/start-tunnel.ps1`](../tools/start-tunnel.ps1), que descarga `cloudflared`, verifica la API y devuelve una URL HTTPS pública temporal para instalar la PWA en iPhone/Android. Detén el túnel con `.\tools\start-tunnel.ps1 -Stop`.

| Punto | Detalle |
|---|---|
| Dependencia | La PC debe estar encendida y la API corriendo. |
| URL | Cambia al reiniciar el túnel; una PWA instalada con la URL anterior deja de cargar datos. |
| Seguridad | Mientras el túnel esté activo, la URL es pública: usa contraseñas fuertes. |
| Estabilidad | Es para probar/instalar; no para producción permanente. |

### 9.2 Docker y Render (standby)

El proyecto conserva [`Dockerfile`](../Dockerfile), [`.dockerignore`](../.dockerignore) y [`render.yaml`](../render.yaml). No son necesarios para el modo local. Si algún día se publica en la nube:

- El plan gratuito de Render duerme el servicio por inactividad y su base gratuita caduca a los 30 días; no sirve para alertas 24/7 ni operación continua.
- Genera `SIGNING_PRIVATE_KEY_PEM` y `JWT_SECRET` persistentes.
- Ejecuta `npm run migrate` antes de arrancar (el contenedor ya lo hace).
- Configura `DATABASE_SSL=true` y un PostgreSQL accesible.
- Activa Meta Cloud API solo cuando tengas credenciales y plantilla aprobada (sección 8).

---

## 10. Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| El celular no abre `http://IP:8080` | Red distinta, IP incorrecta, firewall o API caída. | Verifica `ipconfig`, misma Wi-Fi, regla de firewall del puerto 8080, y que `/health` responda en la PC. |
| No aparece *Instalar app* en el celular | La página se abrió por `http://IP-LAN` (sin HTTPS). | En la PC instala desde `http://127.0.0.1:8080`; en celulares usa el túnel HTTPS o guarda la URL como acceso directo. |
| No aparece *Añadir a pantalla de inicio* en iPhone | Se abrió fuera de Safari o por HTTP. | Abre la URL HTTPS en Safari. |
| La app abre con barra de Safari | Se abrió desde un marcador, no desde el ícono. | Ábrela desde el ícono de la pantalla de inicio. |
| El service worker no se registra | Contexto no seguro (IP por HTTP). | Usa `localhost`/`127.0.0.1` o HTTPS. |
| La app muestra una versión vieja | Caché del shell anterior. | Sube `CACHE_NAME` en `sw.js`, reinicia la API y recarga/cierra y abre la app. |
| «No se pudo conectar con el servidor» | API caída, IP/URL equivocada o sin red local. | Revisa `/health` en la PC, la URL y la conexión Wi-Fi. |
| La sesión expira rápido | `ACCESS_TOKEN_TTL_SECONDS` bajo o refresh revocado. | Revisa configuración y vuelve a iniciar sesión. |
| El botón de WhatsApp no aparece | Ningún gerente activo de la sucursal tiene teléfono. | Entra como gerente → **Mi cuenta** → escribe el WhatsApp con lada internacional y guarda. |
| WhatsApp abre otro chat o no abre | Número mal configurado o app no instalada. | Revisa el teléfono del gerente en **Mi cuenta** (E.164). En celular debe tener WhatsApp instalado. |
| «Verificar sello» dice no válido tras reiniciar | Se usó la clave Ed25519 efímera de desarrollo. | Configura `SIGNING_PRIVATE_KEY_PEM` persistente (sección 7.1). |
| No se puede sellar cierre | Falta la apertura de hoy o el cierre ya existe. | Registra primero la apertura; solo hay un cierre por sucursal y fecha. |
| El gerente no puede sellar | El sellado es exclusivo de `EMPLOYEE`. | Inicia sesión con un usuario Empleado para contar. |
| No llega una alerta automática por WhatsApp | Cloud API está en dry-run o sin credenciales Meta. | Es opcional; el reporte se comparte por `wa.me`. Para activar alertas, configura Meta y `WHATSAPP_DRY_RUN=false`. |
| El número se guarda mal | Falta lada internacional o hay caracteres raros. | Usa `+52…` completo; el backend normaliza a E.164. |

---

## 11. Referencias

- [`README.md`](../README.md) — arranque rápido y estado del proyecto.
- [`docs/03-ui-ux-jefe.md`](03-ui-ux-jefe.md) — diseño de la interfaz de gerente y notas de la app de conteo.
- [`docs/04-auditoria-notificaciones.md`](04-auditoria-notificaciones.md) — algoritmo de descuadres y alertas.
- [`docs/05-modulos-api.md`](05-modulos-api.md) — endpoints, RBAC y contratos.
- [`backend/.env.example`](../backend/.env.example) — variables de entorno.
- [`backend/src/modules/reports/routes.ts`](../backend/src/modules/reports/routes.ts) — estado del día, reportes y verificación.
- [`backend/src/modules/notifications/routes.ts`](../backend/src/modules/notifications/routes.ts) — destinatarios de WhatsApp y estado del canal.
- [`schema/migrations/001_whatsapp_notifications.sql`](../schema/migrations/001_whatsapp_notifications.sql) — tabla `whatsapp_deliveries` y triggers.
