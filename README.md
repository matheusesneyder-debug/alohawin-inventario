# AlohaWin Inventario

Documentación, API y **PWA instalable** para el inventario de bebidas de AlohaWin, basado **solo en conteos físicos manuales** (sin POS).

> **Roles:** Empleado (conteos) y Jefe / Inventory Manager (analítica, auditoría y pedidos).
> **Nube:** PostgreSQL + API Fastify + WhatsApp Cloud API. La PWA del Jefe se instala desde Safari en el iPhone.
> **Alertas críticas:** llegan por WhatsApp aunque la app esté cerrada o el teléfono bloqueado. Web Push/FCM queda como canal complementario.

---

## Entregables

| # | Entregable | Archivo |
|---|---|---|
| 1 | Arquitectura de software y decisiones técnicas | [`docs/01-arquitectura.md`](docs/01-arquitectura.md) |
| 2 | Modelo de datos, reglas de integridad y métricas | [`docs/02-modelo-de-datos.md`](docs/02-modelo-de-datos.md) |
| 3 | UI/UX detallada del panel del Jefe | [`docs/03-ui-ux-jefe.md`](docs/03-ui-ux-jefe.md) |
| 4 | Auditoría de cuadres, firma digital y alertas por WhatsApp | [`docs/04-auditoria-notificaciones.md`](docs/04-auditoria-notificaciones.md) |
| 5 | Módulos, API, RBAC y flujo offline | [`docs/05-modulos-api.md`](docs/05-modulos-api.md) |
| 6 | Plan de entrega, pruebas y operación | [`docs/06-plan-entrega.md`](docs/06-plan-entrega.md) |
| 7 | DDL PostgreSQL completo y ejecutable | [`schema/schema.sql`](schema/schema.sql) |
| 8 | Implementación de la API (TypeScript + PostgreSQL) | [`backend/src/`](backend/src/) |
| 9 | Prototipo interactivo aprobado del panel del Jefe | [`prototype/index.html`](prototype/index.html) |
| 10 | **PWA funcional instalable en iPhone** | [`app/`](app/) |
| 11 | Guía de instalación PWA y WhatsApp real | [`docs/07-pwa-instalacion.md`](docs/07-pwa-instalacion.md) |

El prototipo se abre directamente en el navegador (sin dependencias ni build) y permite probar el semáforo, las tarjetas de pedido, las alertas y el equipo. La carpeta `app/` contiene la versión conectada a la API real: login, dashboard, inventario, alertas y equipo.

---

## Estado actual (noviembre 2026)

| Pieza | Estado |
|---|---|
| Documentación y modelo de datos | **Completos** |
| API Fastify + PostgreSQL | **Funcionando**; auth, RBAC, catálogo, reportes, alertas, dashboard y notificaciones |
| Pruebas de integración | **7/7 pasan** contra PostgreSQL 16 |
| PWA del Jefe | **Funcionando** en `http://127.0.0.1:8080/` |
| WhatsApp | **Dry-run** por defecto; el envío real requiere credenciales de Meta |
| Instalación en iPhone real | Pendiente de probar con HTTPS o con la app publicada |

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

Abre **http://127.0.0.1:8080/** en el navegador. La API queda en `/v1` y la PWA se sirve desde la raíz, así que no hay CORS ni puertos separados.

Credenciales sembradas de desarrollo:

| Rol | Usuario | Contraseña |
|---|---|---|
| Jefe / dueño | `dueno` | `AlohaWin2026!` |
| Empleado | `empleado` | `Empleado2026!` |

> Cambia estas contraseñas y configura `JWT_SECRET` antes de publicar. El bloqueo por intentos fallidos y el cambio obligatorio de contraseña temporal ya están implementados.

### Abrir en el iPhone con HTTPS

Con la API local corriendo, en otra terminal:

```powershell
.\tools\start-tunnel.ps1
```

Devuelve una URL `https://….trycloudflare.com` válida mientras la PC y la API sigan encendidas. La primera vez descarga `cloudflared.exe` (~53 MB). Detén el túnel con `.\tools\start-tunnel.ps1 -Stop`.

Para una URL fija, el proyecto incluye `Dockerfile` y `render.yaml`: consulta la sección 8 de [`docs/07-pwa-instalacion.md`](docs/07-pwa-instalacion.md).

---

## PWA en el iPhone

1. Publica la app en **HTTPS**. La vía más rápida es `.\tools\start-tunnel.ps1`; para una URL fija usa Docker/Render (ver [`docs/07-pwa-instalacion.md`](docs/07-pwa-instalacion.md)). `http://localhost` solo sirve para probar en la computadora.
2. Abre la URL en **Safari** en el iPhone. No la abras dentro de WhatsApp, Instagram u otra app.
3. Toca **Compartir → Añadir a pantalla de inicio → Añadir**.
4. Inicia sesión con la cuenta del Jefe.
5. En **Mi cuenta**, registra el WhatsApp del dueño con lada internacional (por ejemplo `+5215512345678`) y deja activo *Recibir alertas críticas por WhatsApp*.

**Qué funciona instalada:** shell offline del service worker, dashboard, alta/edición de productos, bandeja de alertas, usuarios y estado de WhatsApp.

**Limitaciones reales de iOS:** Web Push en iPhone requiere iOS 16.4 o superior y que la PWA esté instalada; por eso el canal crítico es **WhatsApp**, que no depende de la PWA. La PWA no se puede instalar desde `file://`: necesita HTTPS o `localhost`.

---

## WhatsApp Cloud API

El envío usa una **plantilla aprobada** de Meta con cinco variables: sucursal, bebida, mensaje, severidad y fecha. En desarrollo `WHATSAPP_DRY_RUN=true` encola y marca las entregas como `SENT` sin llamar a Meta.

Para activar el envío real:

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

5. Reinicia la API y revisa **Mi cuenta → Estado de WhatsApp** dentro de la PWA.
6. Genera un descuadre de prueba y confirma que llega al iPhone del dueño con la app cerrada.

Los detalles operativos, la plantilla y los pasos de despliegue están en [`docs/07-pwa-instalacion.md`](docs/07-pwa-instalacion.md).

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
┌─────────────────────┐        ┌─────────────────────┐
│ App Empleado        │        │ PWA del Jefe        │
│ (conteos, fase 2)   │        │ iPhone · instalable │
└──────────┬──────────┘        └──────────┬──────────┘
           │ HTTPS · JWT                  │ HTTPS · JWT
           ▼                              ▼
      ┌────────────────────────────────────────┐
      │ API Fastify + PWA (@fastify/static)    │
      │ auth · reportes · auditoría · alertas  │
      │ catálogo · dashboard · WhatsApp        │
      └───────────────┬────────────────────────┘
                      │ SQL transaccional
              ┌───────▼────────┐
              │ PostgreSQL 16  │  ← fuente de verdad
              │ Docker / Cloud │
              └───────┬────────┘
                      │ outbox (misma transacción)
              ┌───────▼────────┐      ┌──────────────────┐
              │ Workers        │─────▶│ WhatsApp Cloud   │
              │ auditoría/cola │      │ API (Meta)       │
              └───────┬────────┘      └────────┬─────────┘
                      │                        │
              ┌───────▼────────┐               ▼
              │ Cloud Storage  │      Mensaje al iPhone
              │ fotos/fase 2   │      (app cerrada)
              └────────────────┘
```

## Decisiones clave

1. **PostgreSQL, no Firestore**, para el núcleo: los cuadres, las firmas y los indicadores necesitan transacciones, restricciones únicas, agregaciones SQL y un rastro de auditoría confiable.
2. **Un reporte por evento de conteo** (`OPENING`, `ENTRY`, `CLOSING`, `SPECIAL_AUDIT`), cada uno firmado e inmutable. El "Reporte Diario" es la vista consolidada de esos eventos.
3. **Cálculo de ventas sin POS:** `ventas estimadas = apertura + entradas − cierre − mermas`. Se muestra siempre como estimación y con la fórmula visible.
4. **Sello digital Ed25519 + cadena de hashes** por sucursal. El `employee_id` viene del JWT y queda vinculado al contenido firmado; ni el cliente ni el empleado pueden alterar un reporte sellado.
5. **Outbox transaccional + workers** para que una alerta no se pierda si WhatsApp o FCM fallan. La cola de WhatsApp es independiente de la de push y usa backoff con idempotencia.
6. **WhatsApp como canal crítico:** una plantilla aprobada llega al iPhone con la app cerrada o el teléfono bloqueado. La PWA y la bandeja in-app son el respaldo visible.
7. **PWA instalable, no app nativa en v1:** se sirve desde la misma API, comparte origen con `/v1` y se instala desde Safari. Web Push/FCM queda como complemento.
8. **Lenguaje natural generado en el servidor** (`kpi-copy`), no en el cliente: una sola fuente de verdad para números, comparaciones y mensajes.
9. **Offline-first en la app del empleado** (fase 2): borradores locales e idempotencia por `client_uuid`; el sello solo existe cuando el servidor confirma.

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
- API: **funcionando** con PostgreSQL 16; pruebas de integración 7/7.
- PWA del Jefe: **funcionando** en `http://127.0.0.1:8080/` e instalable con HTTPS.
- WhatsApp: **dry-run** por defecto; el envío real requiere credenciales de Meta.
- Prototipo: **navegable e interactivo** como referencia visual aprobada.
- Pendiente: probar la PWA y el WhatsApp real en el iPhone del dueño.
