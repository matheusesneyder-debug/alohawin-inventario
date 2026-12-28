# AlohaWin Inventario

Documentación, API y **PWA instalable** para el inventario de bebidas de AlohaWin, basado **solo en conteos físicos manuales** (sin POS).

> **Roles:** Empleado (`EMPLOYEE`: conteos y envío de sus reportes) y Gerente/Jefe (`MANAGER`: analítica, auditoría, reportes de todos y equipo).
> **Modo local (recomendado):** la computadora central ejecuta PostgreSQL + API Fastify y sirve la PWA. La PWA se instala en la PC en `http://127.0.0.1:8080`; los celulares entran por `http://<IP-LAN>:8080` en la misma red.
> **WhatsApp:** cualquier autor del inventario comparte el reporte sellado con un botón que abre `wa.me/<número del gerente>` con el texto ya escrito. No requiere Meta Cloud API.
> **Alertas automáticas:** la cola de WhatsApp Cloud API (Meta) queda en standby/dry-run para cuando se configuren credenciales.

---

## Entregables

| # | Entregable | Archivo |
|---|---|---|
| 1 | Arquitectura de software y decisiones técnicas | [`docs/01-arquitectura.md`](docs/01-arquitectura.md) |
| 2 | Modelo de datos, reglas de integridad y métricas | [`docs/02-modelo-de-datos.md`](docs/02-modelo-de-datos.md) |
| 3 | UI/UX detallada del panel del Jefe y notas de la app de conteo | [`docs/03-ui-ux-jefe.md`](docs/03-ui-ux-jefe.md) |
| 4 | Auditoría de cuadres, firma digital y alertas por WhatsApp | [`docs/04-auditoria-notificaciones.md`](docs/04-auditoria-notificaciones.md) |
| 5 | Módulos, API, RBAC y flujo offline | [`docs/05-modulos-api.md`](docs/05-modulos-api.md) |
| 6 | Plan de entrega, pruebas y operación | [`docs/06-plan-entrega.md`](docs/06-plan-entrega.md) |
| 7 | DDL PostgreSQL completo y ejecutable | [`schema/schema.sql`](schema/schema.sql) |
| 8 | Implementación de la API (TypeScript + PostgreSQL) | [`backend/src/`](backend/src/) |
| 9 | Prototipo interactivo aprobado del panel del Jefe | [`prototype/index.html`](prototype/index.html) |
| 10 | **PWA funcional para empleados y gerente (v1.2.0)** | [`app/`](app/) |
| 11 | Guía de PWA local, red del local y WhatsApp directo | [`docs/07-pwa-instalacion.md`](docs/07-pwa-instalacion.md) |

El prototipo se abre directamente en el navegador (sin dependencias ni build) y permite probar el semáforo, las tarjetas de pedido, las alertas y el equipo. La carpeta `app/` contiene la versión conectada a la API real: login por rol, conteo de apertura/entrada/cierre, Mis envíos, Reportes con fecha y sello, WhatsApp directo, dashboard, inventario, alertas y equipo.

---

## Estado actual (diciembre 2026)

| Pieza | Estado |
|---|---|
| Documentación y modelo de datos | **Completos** |
| API Fastify + PostgreSQL | **Funcionando**; auth, RBAC, usuarios, catálogo, reportes sellados, alertas, dashboard, notificaciones y destinatarios de WhatsApp |
| Pruebas de integración | **10/10 pasan** contra PostgreSQL 16 |
| PWA empleado + gerente (v1.2.0) | **Funcionando** en `http://127.0.0.1:8080/`; instalable en la PC |
| Flujo de conteo | Apertura, entradas y cierre sellados en el servidor con fecha; Mis envíos por empleado; Reportes por fecha para el gerente |
| WhatsApp de reportes | **Directo con `wa.me`** al número del gerente configurado en Mi cuenta; sin tokens ni plantillas |
| Alertas automáticas WhatsApp Cloud API | **Standby / dry-run**; opcional, requiere credenciales de Meta |
| Celulares en red local | Funciona en navegador por `http://<IP-LAN>:8080`; instalación PWA en celular requiere HTTPS (túnel incluido) |

### Arranque rápido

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

Abre **http://127.0.0.1:8080/** en la PC. La API queda en `/v1` y la PWA se sirve desde la raíz, así que no hay CORS ni puertos separados.

Para que los empleados entren desde su celular, ambos equipos deben estar en la misma red local. Obtén la IP de la PC con `ipconfig` (por ejemplo `192.168.1.50`) y abre **http://192.168.1.50:8080/** en el celular. Si Windows bloquea la conexión, permite Node.js en redes privadas o crea la regla de firewall del puerto 8080 (ver [`docs/07-pwa-instalacion.md`](docs/07-pwa-instalacion.md)).

Credenciales sembradas de desarrollo:

| Rol | Usuario | Contraseña |
|---|---|---|
| Gerente / dueño | `dueno` | `AlohaWin2026!` |
| Empleado | `empleado` | `Empleado2026!` |

> **Antes de uso real:** cambia estas contraseñas, desactiva cuentas de prueba y configura `JWT_SECRET` y `SIGNING_PRIVATE_KEY_PEM` persistentes en `backend/.env`. Si no fijas la clave de firma, la clave efímera de desarrollo cambia al reiniciar y los sellos anteriores dejan de verificar.

### Instalar en la PC y abrir en celulares

1. **PC central:** en Chrome/Edge abre `http://127.0.0.1:8080/` y usa **Instalar AlohaWin** (barra de direcciones o aviso de la app). Ahí sí funciona el service worker porque `localhost` es contexto seguro.
2. **Celulares:** abre `http://<IP-LAN>:8080/` en el navegador. Funciona para iniciar sesión, sellar conteos, ver Mis envíos/Reportes y abrir WhatsApp. El service worker y la instalación como PWA **no** se activan por HTTP en una IP; para instalar en iPhone/Android usa el túnel HTTPS.
3. **Gerente:** en **Mi cuenta** escribe su WhatsApp con lada internacional (ej. `+52 55 1234 5678`) y guarda. Ese número reciben los empleados en el botón **Abrir WhatsApp de {gerente}**.

### Instalar en iPhone con HTTPS (opcional)

Con la API local corriendo, en otra terminal:

```powershell
.\tools\start-tunnel.ps1
```

Devuelve una URL `https://….trycloudflare.com` válida mientras la PC y la API sigan encendidas. La primera vez descarga `cloudflared.exe` (~53 MB). Detén el túnel con `.\tools\start-tunnel.ps1 -Stop`.

Para una URL fija, el proyecto incluye `Dockerfile` y `render.yaml`: consulta la sección 9 de [`docs/07-pwa-instalacion.md`](docs/07-pwa-instalacion.md).

---

## PWA en la PC y en el iPhone

- **PC central:** se instala desde Chrome/Edge en `http://127.0.0.1:8080/` (ícono **Instalar** en la barra de direcciones o aviso **Instala AlohaWin**). Funciona sin barra del navegador y guarda el shell en caché.
- **Celulares por red local:** abren `http://<IP-LAN>:8080/` en el navegador. Pueden sellar conteos, ver sus envíos/reportes y abrir WhatsApp. Al no ser HTTPS, el service worker y la instalación PWA no se activan.
- **iPhone/Android instalado (opcional):** usa HTTPS con `.\tools\start-tunnel.ps1`; abre la URL `https://….trycloudflare.com` en **Safari** (no dentro de WhatsApp u otra app) y toca **Compartir → Añadir a pantalla de inicio → Añadir**.

**Qué funciona en la PWA v1.2.0:**

- Empleado: Conteo (apertura, entrada con proveedor/factura, cierre con merma), Mis envíos, detalle con sello y botón de WhatsApp, Mi cuenta.
- Gerente: Inicio, Inventario, Reportes por fecha con detalle y verificación de sello, Alertas, Equipo, Mi cuenta con WhatsApp del gerente.

**Limitaciones reales:** el service worker/instalación requiere HTTPS o `localhost`; por eso la PC instala en `127.0.0.1:8080` y los celulares en HTTP local solo usan la app en navegador. El envío del reporte por WhatsApp (`wa.me`) no depende del service worker ni de Meta: solo necesita WhatsApp en el dispositivo que pulsa **Enviar**.

---

## WhatsApp de reportes y alertas automáticas (opcional)

### Reportes por WhatsApp directo (flujo principal)

1. El empleado sella su conteo en la PWA; la API lo guarda firmado con fecha.
2. En el detalle toca **Abrir WhatsApp de {gerente}**.
3. Se abre `https://wa.me/<solo dígitos del gerente>?text=<reporte completo>`.
4. El empleado pulsa **Enviar**. El gerente recibe el texto con sucursal, fecha, tipo, productos, merma, folio y sello.
5. El gerente configura su número en **Mi cuenta → WhatsApp del gerente**; si hay varios gerentes con teléfono en la sucursal, la app permite elegir destinatario.

No se usan tokens, plantillas ni API de Meta. El reporte siempre queda sellado en PostgreSQL aunque no se comparta por WhatsApp.

### Alertas automáticas por Cloud API (standby)

La tabla `whatsapp_deliveries` y el worker de Meta siguen disponibles para enviar alertas de descuadre cuando existan credenciales. En desarrollo `WHATSAPP_DRY_RUN=true` encola y marca las entregas como `SENT` sin llamar a Meta. No es necesario para operar el inventario local.

Para activarlo algún día:

1. Crea una app en **Meta for Developers → WhatsApp Business**.
2. Obtén el **Phone Number ID** y un **token permanente** de System User.
3. Crea y aprueba la plantilla `alohawin_alerta_descuadre` en español (`es_MX`) con las cinco variables en orden.
4. Configura en `backend/.env`:

```env
WHATSAPP_ENABLED=true
WHATSAPP_DRY_RUN=false
WHATSAPP_PHONE_NUMBER_ID=1234567890
WHATSAPP_ACCESS_TOKEN=EAAG...
WHATSAPP_TEMPLATE_NAME=alohawin_alerta_descuadre
WHATSAPP_TEMPLATE_LANGUAGE=es_MX
WHATSAPP_MIN_SEVERITY=HIGH
```

5. Reinicia la API y revisa **Mi cuenta → Estado de WhatsApp** dentro de la PWA (solo gerente).
6. Genera un descuadre de prueba y confirma que llega al teléfono del gerente con la app cerrada.

Los detalles operativos, la plantilla y los pasos de despliegue están en [`docs/07-pwa-instalacion.md`](docs/07-pwa-instalacion.md) y [`docs/04-auditoria-notificaciones.md`](docs/04-auditoria-notificaciones.md).

### Vista previa

| Inicio | Pedidos | Equipo |
|---|---|---|
| ![Inicio del panel](prototype/preview-home.jpg) | ![Sugerencias de pedido](prototype/preview-orders.jpg) | ![Precisión del equipo](prototype/preview-team.jpg) |

**Qué puedes probar en el prototipo:**

- Tocar los segmentos o leyendas del semáforo para ver las bebidas de cada estado.
- Aprobar un pedido, ajustar cajas y confirmar la generación de la orden.
- Resolver una alerta, pedir un reconteo o simular la notificación push (aparece sola a los 2 segundos o con el botón de la pantalla de Alertas).
- Abrir el centro de notificaciones con la campana.
- Expandir la ficha de cada empleado y consultar su precisión explicada.
- Cambiar entre Sugerencias, En camino e Historial en Pedidos.
- Abrir los modales "¿Cómo lo calculamos?" y "¿Qué significa?".

---

## Arquitectura en 30 segundos

```text
┌──────────────────────────┐        ┌──────────────────────────┐
│ Celulares del local      │        │ PC central (servidor)    │
│ Empleados y gerente      │        │ PWA instalada            │
│ http://<IP-LAN>:8080     │        │ http://127.0.0.1:8080    │
└────────────┬─────────────┘        └────────────┬─────────────┘
             │ Red local · JWT                   │ Mismo origen
             └─────────────────┬──────────────────┘
                               ▼
              ┌─────────────────────────────────────┐
              │ API Fastify + PWA (@fastify/static) │
              │ auth · usuarios · catálogo          │
              │ reportes sellados · alertas         │
              │ dashboard · WhatsApp/wa.me          │
              └──────────────────┬──────────────────┘
                                 │ SQL transaccional
                       ┌─────────▼──────────┐
                       │ PostgreSQL 16      │  ← fuente de verdad
                       │ Docker local       │
                       └─────────┬──────────┘
                                 │ outbox (misma transacción)
                       ┌─────────▼──────────┐     ┌──────────────────────┐
                       │ Workers            │────▶│ WhatsApp Cloud API   │
                       │ auditoría / cola   │     │ (Meta, standby)      │
                       └────────────────────┘     └──────────────────────┘

Compartir reporte: botón en la PWA → https://wa.me/<gerente>?text=<reporte>
(abre WhatsApp en el celular/PC; el usuario pulsa Enviar; sin API de Meta)
```

## Decisiones clave

1. **PostgreSQL, no Firestore**, para el núcleo: los cuadres, las firmas y los indicadores necesitan transacciones, restricciones únicas, agregaciones SQL y un rastro de auditoría confiable.
2. **Un reporte por evento de conteo** (`OPENING`, `ENTRY`, `CLOSING`, `SPECIAL_AUDIT`), cada uno firmado e inmutable. El "Reporte Diario" es la vista consolidada de esos eventos.
3. **Cálculo de ventas sin POS:** `ventas estimadas = apertura + entradas − cierre − mermas`. Se muestra siempre como estimación y con la fórmula visible.
4. **Sello digital Ed25519 + cadena de hashes** por sucursal. El `employee_id` viene del JWT y queda vinculado al contenido firmado; ni el cliente ni el empleado pueden alterar un reporte sellado.
5. **Outbox transaccional + workers** para que una alerta no se pierda si WhatsApp o FCM fallan. La cola de WhatsApp es independiente de la de push y usa backoff con idempotencia.
6. **WhatsApp directo para reportes:** botón `wa.me` con el texto ya escrito al número del gerente; sin tokens ni plantillas de Meta. La cola de Cloud API queda en standby para alertas automáticas.
7. **PWA multirol, no app nativa en v1:** se sirve desde la misma API, comparte origen con `/v1`, se instala en la PC (`localhost`) y se usa en celulares por la red local. Fue construida sobre el diseño aprobado del prototipo.
8. **Lenguaje natural generado en el servidor** (`kpi-copy`), no en el cliente: una sola fuente de verdad para números, comparaciones y mensajes.
9. **Sellado obligatorio en servidor:** el conteo solo existe cuando la API lo firma y guarda con `client_uuid` idempotente; el empleado puede reintentar sin duplicar. El offline robusto con cola local queda como evolución.

## Cómo leer esta entrega

- Si vas a **implementar la base de datos**, empieza por [`schema/schema.sql`](schema/schema.sql) y luego [`docs/02-modelo-de-datos.md`](docs/02-modelo-de-datos.md).
- Si vas a **diseñar la app**, abre el prototipo y lee [`docs/03-ui-ux-jefe.md`](docs/03-ui-ux-jefe.md).
- Si vas a **programar la alerta**, ve directo a [`docs/04-auditoria-notificaciones.md`](docs/04-auditoria-notificaciones.md) y `backend/src/modules/audits/`.
- Si vas a **planear el proyecto**, revisa [`docs/06-plan-entrega.md`](docs/06-plan-entrega.md).

## Supuestos de negocio

- Una empresa, una o varias sucursales/almacenes; zona horaria configurable por sucursal.
- Un solo conteo de apertura y uno de cierre por sucursal y día (las entradas pueden ser varios registros).
- Los empleados cuentan con su usuario personal; el jefe puede supervisar varias sucursales.
- La "venta" es una **estimación de consumo** derivada de los conteos, porque no hay POS.
- Las mermas son opcionales; si no se registran, se asumen cero y se indica en la interfaz.
- El teléfono del jefe puede estar bloqueado o la app cerrada: se usa una notificación de sistema con payload `notification` + `data` y canal de alta prioridad.

## Métricas centrales

| Métrica | Fórmula |
|---|---|
| Ventas estimadas del día | `apertura + entradas − cierre − mermas` |
| Variación vs. jueves pasado | `(hoy − hace_7_días) / hace_7_días × 100` |
| Días de cobertura | `stock_actual / promedio_ventas_diarias(14 días)` |
| Pedido sugerido | `ceil((promedio_diario × (cobertura_objetivo + lead_time) − stock) / unidades_por_caja)` |
| Precisión del empleado | `100 × (1 − unidades_de_diferencia / unidades_esperadas)` en 30 días |
| Descuadre | `apertura_hoy − cierre_ayer` por bebida |

## Estado

- Diseño y documentación: **completos**.
- API: **funcionando** con PostgreSQL 16; pruebas de integración 10/10.
- PWA empleado/gerente v1.2.0: **funcionando** en `http://127.0.0.1:8080/`; instalable en la PC.
- Red local: **funcionando** en navegador de celulares por `http://<IP-LAN>:8080`.
- WhatsApp de reportes: **directo con `wa.me`** al número del gerente configurado en Mi cuenta.
- Alertas automáticas Cloud API: **standby/dry-run**; requieren credenciales Meta si se activan.
- Prototipo: **navegable e interactivo** como referencia visual aprobada.
- Pendiente: prueba real en celulares del local (misma Wi-Fi) e instalación PWA en iPhone/Android por HTTPS si se requiere.
