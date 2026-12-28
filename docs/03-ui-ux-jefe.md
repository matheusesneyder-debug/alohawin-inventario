# 03 · UI/UX del panel del Jefe

## 1. Principio rector: "explica, no solo muestres"

El jefe no es analista. Cada pantalla debe responder, en este orden:

1. **¿Qué está pasando?** (una frase en lenguaje natural)
2. **¿Por qué?** (el dato que lo explica, sin fórmulas a la vista)
3. **¿Qué hago ahora?** (una acción clara, un botón)

Nunca se muestra una tabla cruda como pantalla principal. Los detalles numéricos existen, pero viven detrás de un toque ("Ver detalle" / "¿Por qué?").

> **Implementación actual (v1.2.0):** la PWA de [`app/`](../app/) sigue este diseño y sirve a **dos roles**: el gerente (`MANAGER`) usa el panel descrito aquí más la pestaña **Reportes**; el empleado (`EMPLOYEE`) usa **Conteo** y **Mis envíos** sobre los mismos tokens visuales. El envío de reportes por WhatsApp es directo con `wa.me` al número del gerente configurado en **Mi cuenta**; las alertas automáticas por Meta Cloud API quedan en standby. La notificación push descrita en la sección 10 queda como complemento para una futura app nativa. Ver [`docs/07-pwa-instalacion.md`](07-pwa-instalacion.md).

### Reglas de copy

- Voz activa, segunda persona y cero jerga: "Te quedan 3 días de Coca-Cola", no "coverage ratio = 3.1".
- Números redondeados en el titular; exactos en el detalle.
- Comparaciones con referencia humana: "que el jueves pasado", "que tu promedio", no "vs. periodo t-7".
- Sin culpa: "Faltan 5 unidades" en lugar de "Carlos reportó mal".
- Siempre una salida: cada tarjeta de problema tiene un botón o un enlace para actuar.
- Máximo 2 líneas de texto en una tarjeta; el resto se expande.

## 2. Sistema de diseño

### 2.1 Paleta

| Token | Hex | Uso |
|---|---|---|
| `--bg` | `#F4F7FB` | Fondo de la app. |
| `--surface` | `#FFFFFF` | Tarjetas, hojas, modales. |
| `--ink` | `#10213D` | Texto principal y cabecera. |
| `--muted` | `#5B6B84` | Texto secundario. |
| `--line` | `#E3E9F2` | Bordes y divisores. |
| `--brand` | `#2453D4` | Acción primaria, enlaces, selección. |
| `--brand-soft` | `#EAF0FF` | Fondos de apoyo. |
| `--green` | `#157A52` | Semáforo verde, éxito. |
| `--green-soft` | `#E7F7EF` | Fondo de estado verde. |
| `--amber` | `#9A6100` | Semáforo ámbar, advertencia. |
| `--amber-soft` | `#FFF4E0` | Fondo de estado ámbar. |
| `--red` | `#B4232F` | Semáforo rojo, error, descuadre. |
| `--red-soft` | `#FDEBED` | Fondo de estado rojo. |
| `--navy` | `#0E1B33` | Tarjeta hero y cabecera oscura. |

**Regla de accesibilidad:** el color nunca es el único portador de significado. Cada estado lleva icono + etiqueta textual (`Crítico`, `Cuidado`, `Saludable`) y un patrón distinto en el gráfico (relleno, rayas, puntos) para daltonismo.

Contraste mínimo AA: texto `--muted` sobre blanco ≥ 4.5:1; texto de estado sobre su fondo suave ≥ 4.5:1. No usar el verde/rojo brillante como color de texto sobre blanco.

### 2.2 Tipografía

| Rol | Tamaño / interlineado | Peso |
|---|---|---|
| Display (héroe) | 32 / 38 | 800 |
| Título de pantalla | 24 / 30 | 800 |
| Título de tarjeta | 18 / 24 | 700 |
| Cuerpo | 15 / 22 | 500 |
| Secundario | 13 / 18 | 500 |
| Etiqueta / chip | 12 / 16 | 700, mayúsculas suaves |

Fuente: **Inter** (o la del sistema si no está disponible). Números tabulares en KPIs para evitar saltos.

### 2.3 Espaciado, radios y sombras

- Escala: 4, 8, 12, 16, 20, 24, 32.
- Márgenes laterales: 20 px.
- Radios: tarjetas 20 px; botones 14 px; chips 999 px; hoja inferior 28 px arriba.
- Sombra de tarjeta: `0 8px 24px rgba(16,33,61,.06)`.
- Altura táctil mínima: 48 px.
- Separación entre tarjetas: 16 px.

### 2.4 Iconografía

- Iconos de línea de 24 px, trazo 2 px.
- Estado: `✓` verde, `!` ámbar, `▲` rojo (o `⚠`), `–` gris.
- Bebidas: foto o ilustración; si no hay, inicial sobre color de categoría.
- Nunca emojis como único indicador de estado (sí como apoyo visual en copy informal).

## 3. Mapa de navegación

```text
┌─────────────────────────────────────────────────────────────┐
│ Inicio        Alertas        Equipo        Pedidos          │
└─────────────────────────────────────────────────────────────┘
      │             │             │              │
      │             │             │              └── Detalle de pedido
      │             │             └── Perfil de empleado
      │             └── Detalle de alerta → Pedir reconteo
      ├── Semáforo → Hoja de bebidas por estado
      ├── Tarjeta de pedido → Confirmar / Ajustar
      ├── KPI → Detalle de bebida
      └── Avatar → Auditoría general · Configuración · Salir
```

En la implementación v1.2.0 el gerente tiene cinco pestañas fijas (**Inicio**, **Inventario**, **Reportes**, **Alertas**, **Equipo**) y el empleado dos (**Conteo**, **Mis envíos**). "Auditoría general" y "Configuración" viven en el menú del avatar para no saturar la barra; la app decide las pestañas visibles según el rol del JWT y nunca muestra pantallas de gerente a un empleado (ni al revés).

## 4. Pantalla 1 · Inicio

### 4.1 Wireframe

```text
┌───────────────────────────────────────────┐
│  Buenos días, Marta            [🔔 3] [MP]│
│  Jueves 5 de noviembre · Almacén Centro    │
│                                           │
│  ┌─────────────────────────────────────┐  │
│  │ RESUMEN DE HOY                      │  │
│  │ Se vendieron                        │  │
│  │ 128 bebidas          ↗ 12%          │  │
│  │ más que el jueves pasado            │  │
│  │ ▁▂▃▅▆▅▇  (mini gráfico 7 días)      │  │
│  │ ¿Cómo lo calculamos?                │  │
│  └─────────────────────────────────────┘  │
│                                           │
│  ┌─────────────────────────────────────┐  │
│  │ Stock por estado                    │  │
│  │        ╭───────╮                    │  │
│  │       │  20   │   ● 12 Saludable    │  │
│  │       │ bebidas│   ●  5 Cuidado     │  │
│  │        ╰───────╯   ●  3 Crítico     │  │
│  │ Toca un color para ver cuáles son   │  │
│  └─────────────────────────────────────┘  │
│                                           │
│  Necesitan tu atención           Ver todo │
│  ┌─────────────────────────────────────┐  │
│  │ 🥤 Coca-Cola          CRÍTICO       │  │
│  │ Te quedan 30 unidades: 3 días       │  │
│  │ Vendes ~10 al día · pide 5 cajas    │  │
│  │ [ Aprobar y generar pedido ]        │  │
│  │ Ajustar cantidad                    │  │
│  └─────────────────────────────────────┘  │
│  ┌─────────────────────────────────────┐  │
│  │ 🍺 Cerveza Club       CRÍTICO       │  │
│  │ Te quedan 16 unidades: 2 días       │  │
│  │ [ Aprobar y generar pedido ]        │  │
│  └─────────────────────────────────────┘  │
│                                           │
│  Lo que pasó hoy                          │
│  ┌────────────┐ ┌────────────┐            │
│  │ Más vendida│ │ Sorpresa   │            │
│  │ Corona 45  │ │ Club +40%  │            │
│  └────────────┘ └────────────┘            │
│                                           │
│  Reportes del equipo            4 de 5    │
│  Juan ✓ · Ana ✓ · Luis ✓ · María ✓ · ...  │
│                                           │
│  [Inicio] [Alertas] [Equipo] [Pedidos]    │
└───────────────────────────────────────────┘
```

### 4.2 Cabecera

- Saludo según hora local de la sucursal: "Buenos días/tardes/noches, {nombre}".
- Fecha y sucursal en una línea secundaria. Si el jefe tiene varias sucursales, un chip permite cambiarla; el cambio recarga todo el dashboard.
- Campana con badge numérico de alertas `OPEN`; al tocarla se abre el centro de notificaciones (hoja lateral/derecha).
- Avatar con menú: perfil, auditoría general, configuración de notificaciones, cerrar sesión.
- Indicador discreto de actualización: "Actualizado hace 2 min" + pull-to-refresh; spinner solo si hay carga inicial.

### 4.3 Hero "Resumen de hoy"

- Fondo navy con gradiente sutil; texto blanco.
- Número grande: total de bebidas vendidas estimadas hoy en la sucursal.
- Chip de comparación: `↗ 12%` verde o `↘ 8%` rojo; abre el detalle del cálculo.
- Mini gráfico de 7 días (barras) sin ejes ni etiquetas; al tocar una barra muestra el día y las unidades.
- Texto de apoyo: "Calculado con tus conteos: apertura + entradas − cierre − mermas". Enlace "¿Cómo lo calculamos?" abre una hoja explicativa con la fórmula y los reportes usados.
- Estados:
  - Sin reportes: "Aún no hay conteos hoy. Cuando tu equipo cierre el turno, verás el resumen aquí."
  - Solo apertura/entradas: "Estamos esperando el cierre para calcular las ventas."
  - Cierre sin apertura: "Falta la apertura de hoy; el cálculo no es confiable." CTA "Pedir conteo de apertura".

### 4.4 Semáforo interactivo

**Anatomía**

- Dona de 180–220 px de diámetro, trazo de 28 px, tres segmentos proporcionales al número de bebidas en cada estado (no al valor monetario; se puede cambiar con un toggle "Por bebidas / Por valor").
- Centro: número total de bebidas + etiqueta "bebidas". Al seleccionar un segmento, el centro muestra el estado y la cantidad (`3 críticas`).
- Leyenda tappable a la derecha/debajo: punto de color + icono + etiqueta + cantidad.
- Microcopy: "Toca un color para ver cuáles son".

**Interacción**

1. Toque en segmento o leyenda → el segmento se expande 4 px, los demás bajan a 60% de opacidad.
2. Se abre una **hoja inferior** (no navegación completa) al 65% de altura con:
   - Título: "3 bebidas en estado crítico".
   - Explicación: "Se pueden agotar en 3 días o menos."
   - Lista ordenada por días restantes ascendentes: miniatura, nombre, "Quedan 30 · 3 días", chip de estado, CTA "Pedir".
   - Botón "Ver todas las bebidas" al final.
3. Toque de nuevo en el mismo segmento o swipe down cierra.
4. En tablet, la hoja se convierte en panel lateral derecho.

**Estados del gráfico**

| Estado | Color | Icono | Texto | Patrón |
|---|---|---|---|---|
| Crítico | `--red` | `▲` | "Crítico" | Sólido |
| Cuidado | `--amber` | `!` | "Cuidado" | Rayas diagonales |
| Saludable | `--green` | `✓` | "Saludable" | Puntos |
| Sin datos | `#98A2B3` | `–` | "Sin historial" | Gris claro |

**Accesibilidad**

- Cada segmento es un `<button>` con `aria-label="3 bebidas en estado crítico"`.
- Navegación por teclado: Tab entre segmentos, Enter abre la hoja.
- La información está también en la leyenda textual, no solo en el gráfico.
- Si `prefers-reduced-motion`, no hay animación de expansión.

### 4.5 Tarjetas de pedido ("Necesitan tu atención")

**Anatomía**

```text
┌──────────────────────────────────────────────┐
│ [foto]  Coca-Cola                 ▲ CRÍTICO  │
│         Te quedan 30 unidades: 3 días        │
│                                              │
│  Por qué: vendes ~10 al día y el proveedor   │
│  tarda 2 días. Para cubrir 9 días, pide      │
│  5 cajas (60 unidades).                      │
│                                              │
│  [ Aprobar y generar pedido ]   Ajustar      │
└──────────────────────────────────────────────┘
```

- Ordenadas por urgencia (días de cobertura ascendente; empate: mayor costo/impacto).
- Máximo 3 tarjetas visibles; "Ver todas" lleva a Pedidos.
- La explicación se puede colapsar; por defecto se muestran 2 líneas.
- El CTA principal es único por tarjeta. "Ajustar" abre un stepper (cajas/unidades) y recalcula el total.
- Al aprobar:
  1. Se abre una hoja de confirmación con proveedor, cantidad, costo estimado y fecha probable de entrega.
  2. El botón cambia a estado "Generando…" y se deshabilita.
  3. Éxito: la tarjeta se transforma en "Pedido #P-2026-0142 generado" con check verde y enlace "Ver pedido".
  4. Error: mensaje claro + "Reintentar"; no se pierde la cantidad ajustada.
- Si el jefe ya pidió suficiente (pedido en camino), la tarjeta desaparece y se muestra "Ya tienes un pedido en camino para esta bebida".
- Si no hay sugerencias: estado vacío positivo: "Todo bien abastecido. No hay pedidos urgentes hoy. 🎉" con ilustración ligera.

**Confirmación**

```text
┌───────────────────────────────────────┐
│  Confirmar pedido                     │
│  Coca-Cola · 5 cajas (60 unidades)    │
│  Proveedor: Bebidas del Norte         │
│  Entrega estimada: sábado 7 nov       │
│  Costo estimado: $1,800               │
│                                       │
│  [ Cancelar ]      [ Generar pedido ] │
└───────────────────────────────────────┘
```

### 4.6 KPIs "Lo que pasó hoy"

Tres tarjetas horizontales (scroll) o grid 2×2:

| Tarjeta | Titular | Detalle | Interacción |
|---|---|---|---|
| Más vendida | "La más vendida fue Corona" | "45 unidades, 12% más que el jueves pasado" | Abre detalle de bebida. |
| Sorpresa | "Club se movió más de lo normal" | "40% arriba de su promedio" | Abre serie de 14 días. |
| Descuadres | "1 descuadre por revisar" | "Faltan 5 unidades de Club" | Abre alerta. |

Los números son grandes; la explicación va debajo en 2 líneas. Sin ejes, sin tablas.

### 4.7 Reportes del equipo

- Progreso: "4 de 5 empleados ya enviaron su cierre".
- Avatares con check; el que falta aparece con inicial y "Pendiente".
- Al tocar un avatar: hora del último reporte y tipo.
- CTA "Enviar recordatorio" (push al empleado) si falta el cierre y ya pasó la hora configurada.
- No mostrar el detalle de cantidades aquí; es una señal de estado, no una tabla.

## 5. Pantalla 2 · Alertas

### 5.1 Estructura

```text
┌───────────────────────────────────────────────┐
│ Alertas                            [Filtros] │
│ 3 sin revisar                                 │
│                                               │
│ HOY                                           │
│ ┌───────────────────────────────────────────┐ │
│ │ ▲ CRÍTICO · Hace 12 min                   │ │
│ │ ¡Alerta de descuadre!                     │ │
│ │ Faltan 5 unidades de Cerveza Club entre   │ │
│ │ el cierre de ayer y la apertura de hoy.   │ │
│ │ Ayer: 40 · Hoy: 35 · Diferencia: −5       │ │
│ │ [Pedir reconteo]  [Marcar como revisada]  │ │
│ └───────────────────────────────────────────┘ │
│                                               │
│ AYER                                          │
│ ┌───────────────────────────────────────────┐ │
│ │ ! ATENCIÓN · Ayer 19:42                   │ │
│ │ Sobran 2 unidades de Corona.              │ │
│ │ Ayer: 18 · Hoy: 20 · Diferencia: +2       │ │
│ │ [Marcar como revisada]                    │ │
│ └───────────────────────────────────────────┘ │
└───────────────────────────────────────────────┘
```

### 5.2 Detalle de una alerta

- Cabecera con estado, severidad y hora.
- Mensaje natural idéntico al push (para que el jefe reconozca lo que vio).
- Tres cifras en formato "Ayer / Hoy / Diferencia", con signo y color.
- Botón "¿Qué pudo pasar?" → hoja con opciones:
  - error de conteo al abrir;
  - error de conteo al cerrar;
  - merma no registrada;
  - consumo no registrado;
  - otra causa (texto libre).
  Al elegir, se registra en `resolution_note` (no se altera el reporte).
- Acciones:
  - **Pedir reconteo**: notifica al empleado que abrió/cerró y crea una tarea; la alerta pasa a `ACKNOWLEDGED` con "Reconteo solicitado".
  - **Marcar como revisada**: pide una nota breve y pasa a `RESOLVED`.
  - **Ver reportes**: abre apertura y cierre lado a lado, con fotos si existen.
- No se permite "borrar" una alerta; se resuelve o se descarta con motivo (`DISMISSED`), y queda en el historial.

### 5.3 Agrupación y filtros

- Agrupar por fecha (Hoy, Ayer, Esta semana, Anteriores).
- Filtros: severidad, estado (sin revisar / revisadas), sucursal.
- Si hay muchas alertas de la misma auditoría, se muestra una tarjeta resumen con "5 bebidas afectadas" y se expande.
- Orden: `CRITICAL` primero, luego `OPEN` antes que resueltas, luego más recientes.

### 5.4 Estado vacío

"Todo en orden. No hay descuadres por revisar. Te avisaremos en cuanto detectemos una diferencia." Con un check grande y suave, sin festejar de más.

## 6. Pantalla 3 · Equipo

### 6.1 Lista

```text
┌───────────────────────────────────────────────┐
│ Equipo                         [Este mes ▾]   │
│ 5 empleados · 92% promedio                    │
│                                               │
│ ┌───────────────────────────────────────────┐ │
│ │ (JP) Juan Pérez          98%  Excelente   │ │
│ │ ████████████████████░  1 descuadre        │ │
│ │ Últimos 30 días · 24 cierres              │ │
│ └───────────────────────────────────────────┘ │
│ ┌───────────────────────────────────────────┐ │
│ │ (CM) Carlos Mendoza      75%  Revisión    │ │
│ │ ███████████████░░░░░  5 descuadres        │ │
│ │ "Requiere revisión por 5 descuadres"      │ │
│ └───────────────────────────────────────────┘ │
└───────────────────────────────────────────────┘
```

- Tarjeta con avatar, nombre, porcentaje grande, barra de progreso y etiqueta.
- Debajo: incidencias del periodo y número de reportes.
- La barra usa el color de la etiqueta, pero también muestra el número y el texto.
- Orden por defecto: menor precisión primero (los que necesitan apoyo), con opción "Mejor precisión".
- "Este mes" / "Últimos 30 días" / "Este trimestre".

### 6.2 Detalle del empleado

- Cabecera con foto, nombre, rol, sucursal y precisión.
- Frase explicativa: "Juan tiene 98% de precisión en sus conteos (Excelente). Su cierre coincide con la apertura del día siguiente casi siempre."
- Mini gráfico de precisión por semana (barras o línea suave).
- Lista de incidencias: fecha, bebida, diferencia, estado. Sin tabla fría: filas con icono y texto.
- "¿Cómo se calcula?" → hoja:
  > Comparamos el cierre de un día con la apertura del día siguiente. Cada unidad de diferencia resta precisión. Si el cierre fue de 40 y la apertura de 35, la diferencia es 5. La precisión se pondera por el total de unidades contadas.
- Acciones: "Enviar recordatorio", "Asignar acompañamiento" (nota interna), "Ver reportes".
- Tono: "Requiere revisión" no "mal empleado". Se sugiere acompañamiento, no sanción.

### 6.3 Estados

- Sin datos: "Aún no hay suficientes cierres para calcular la precisión de este empleado."
- Un solo descuadre: se muestra igual, con nota "Una diferencia puede ser un error puntual; revisa el contexto."
- Empleado inactivo: tarjeta atenuada con etiqueta "Inactivo".

## 7. Pantalla 4 · Pedidos

- Segmentos: **Sugerencias**, **En camino**, **Historial**.
- Sugerencias: mismas tarjetas de acción, con filtro por proveedor y urgencia.
- En camino: orden, proveedor, fecha estimada, unidades, estado; CTA "Marcar como recibido" (suma al inventario como `ENTRY` cuando llegue, previa confirmación).
- Historial: búsqueda por bebida/proveedor, rango de fechas; exportar CSV.
- Detalle de orden: líneas, costos, notas, botón "Cancelar" solo si aún no se envió al proveedor.

## 8. Flujo de auditoría general (jefe)

1. Avatar → **Auditoría general** o botón "Solicitar auditoría" en Inicio.
2. Hoja:
   - Sucursal.
   - Alcance: "Todo el almacén" o categorías específicas.
   - Asignar a: empleado(s) o "quien esté disponible".
   - Fecha límite.
   - Instrucción opcional ("Contar también la bodega trasera").
3. Confirmar → se crea `special_audit_requests` y se envía push al empleado.
4. El empleado ve la tarea en **Hoy** con un banner "El jefe pidió una auditoría total".
5. Al sellar el `SPECIAL_AUDIT`, el jefe recibe una notificación y un resumen comparativo contra el stock del sistema (sin modificar los KPIs diarios automáticamente).
6. El panel muestra "Auditoría completada" con diferencias y opción de revisar.

## 9. Centro de notificaciones (in-app)

- Se abre desde la campana; no reemplaza la push, la complementa.
- Lista cronológica con icono de severidad, título, cuerpo corto y hora.
- No leídas con punto azul; al abrir se marcan como leídas.
- Filtros: todas / descuadres / pedidos / auditorías.
- Si la app estaba cerrada y se perdió una push, al abrir se sincroniza desde `push_deliveries` y `whatsapp_deliveries`.

## 10. Notificación al Jefe: WhatsApp y push opcional

### 10.1 WhatsApp (canal principal)

```text
┌──────────────────────────────────────────────┐
│ AlohaWin                                     │
│ Almacén Centro reporta un descuadre en       │
│ Cerveza Club. Faltan 5 unidades entre el      │
│ cierre de ayer y la apertura de hoy.          │
│ Severidad: Crítica. Fecha: 2026-11-14.        │
│ Revisa la app para el detalle y para resolver │
│ la alerta.                                    │
└──────────────────────────────────────────────┘
```

- Se envía con plantilla aprobada; no depende de que la PWA esté abierta.
- El texto es el mismo que se guarda en `discrepancy_alerts.message`, para que la app y el mensaje no se contradigan.
- Llega con el teléfono bloqueado y con la app cerrada.
- Si el Jefe responde, la conversación queda en su WhatsApp; la resolución formal se hace en la PWA.

### 10.2 Push nativa (complemento)

```text
┌──────────────────────────────────────────────┐
│ AlohaWin Inventario              ahora       │
│ ¡Alerta de descuadre!                        │
│ Faltan 5 unidades de Cerveza Club entre el   │
│ cierre de ayer y la apertura de hoy.         │
└──────────────────────────────────────────────┘
```

- Título corto, cuerpo ≤ 180 caracteres, sin emojis obligatorios.
- En Android, canal **"Descuadres"** con importancia alta, sonido y vibración.
- En iOS, `interruption-level: time-sensitive` (requiere entitlement) y `thread-id: descuadres` para agrupar.
- Al tocar: deep link `alohawin://alertas/{auditId}`.
- Acciones rápidas (Android/iOS):
  - "Ver alerta"
  - "Pedir reconteo"
- Si hay varias bebidas: "Faltan 5 de Cerveza Club y 2 bebidas más. Toca para revisar."
- Si es un sobrante: "Sobran 2 unidades de Corona. Puede ser un error de conteo."
- Si no se contó una bebida: "No se contó Cerveza Club. Ayer cerramos con 40 unidades."

### 10.3 Reglas de interrupción

- `CRITICAL`: siempre por WhatsApp, incluso en horario de descanso (configurable por el jefe).
- `HIGH`: siempre; agrupar si hay más de 3 en 5 minutos.
- `MEDIUM` / `LOW`: solo in-app; no se envían por WhatsApp por defecto.
- No se envía WhatsApp ni push de una alerta ya resuelta.
- Si el jefe está dentro de la app y en la pantalla de alertas, se puede mostrar un banner in-app en lugar de la push (evitar duplicidad). El WhatsApp se envía igual porque es el registro externo.

## 11. Accesibilidad y ergonomía

- Objetivos táctiles ≥ 48×48 px; separación ≥ 8 px.
- Texto escalable hasta 200% sin romper tarjetas; usar `flexShrink` y no alturas fijas.
- Contraste AA en todos los textos; estados con icono + texto.
- Soporte de lector de pantalla: `accessibilityLabel` en cada segmento del semáforo, tarjeta y botón.
- No depender del color para el semáforo (patrones + etiquetas).
- `prefers-reduced-motion`: desactivar animaciones de dona y transiciones largas.
- Una mano: acciones primarias al alcance del pulgar (parte inferior de la tarjeta), barra inferior fija.
- Modo oscuro opcional fase 2; si se implementa, mantener los mismos tokens semánticos.

## 12. Estados de carga, error y vacío

| Situación | UI |
|---|---|
| Carga inicial | Skeleton de tarjetas (no spinner de pantalla completa). |
| Actualización | Pull-to-refresh + texto "Actualizado hace X min"; sin bloquear la lectura. |
| Sin conexión | Banner superior "Sin conexión. Mostrando los últimos datos." No ocultar la información cacheada. |
| Error de servidor | Tarjeta con "No pudimos actualizar el panel" + "Reintentar". Los datos previos se mantienen. |
| Sin sucursal | "Selecciona una sucursal para ver tu panel." |
| Sin datos del día | Mensaje explicativo y CTA para pedir conteo, no un gráfico vacío. |
| Sin permisos | "Tu usuario no tiene acceso a esta sucursal." con contacto de soporte. |

## 13. Movimiento

- Duración 180–240 ms, `ease-out`.
- Dona: transición de opacidad y escala al seleccionar.
- Tarjeta aprobada: check que aparece y ligera elevación; sin confeti excesivo.
- Hoja inferior: slide-up con fondo oscurecido al 40%.
- Respetar reducción de movimiento del sistema.

## 14. Prototipo interactivo

Abre [`prototype/index.html`](../prototype/index.html) en el navegador. Incluye:

- Navegación entre Inicio, Alertas, Equipo y Pedidos.
- Semáforo clickeable con hoja de bebidas por estado.
- Tarjetas de pedido con confirmación, ajuste de cantidad y estado "Pedido generado".
- Simulación de push nativa desde el botón "Simular alerta".
- Alertas con "Pedir reconteo" y "Marcar como revisada".
- Perfiles de empleado expandibles con precisión y descuadres.

Es una referencia visual y de interacción, no el código de producción. En React Native se traduce a componentes (`DonutChart`, `ActionCard`, `StatusPill`, `BottomSheet`, `AccuracyBar`).

## 15. Copy deck rápido

| Situación | Texto |
|---|---|
| Héroe sin cierre | "Estamos esperando el cierre para calcular las ventas de hoy." |
| Stock crítico | "Te quedan 30 unidades: 3 días. Pide 5 cajas para cubrir 9 días." |
| Stock saludable | "Bien abastecido para los próximos 12 días." |
| Sugerencia aprobada | "Pedido #P-2026-0142 generado. Te avisaremos cuando llegue." |
| Alerta crítica | "¡Alerta de descuadre! Faltan 5 unidades de Cerveza Club entre el cierre de ayer y la apertura de hoy." |
| Alerta sobrante | "Sobran 2 unidades de Corona. Puede ser un error de conteo." |
| Sin conteo previo | "No pudimos comparar: no hay cierre de ayer. Te sugerimos revisar el conteo de apertura." |
| Precisión alta | "Juan tiene 98% de precisión en sus conteos (Excelente)." |
| Precisión baja | "Carlos tiene 75% de precisión (Requiere revisión por 5 descuadres este mes)." |
| Sin historial | "Aún no hay suficientes datos para calcular la precisión." |
| Pedido sin urgencias | "Todo bien abastecido. No hay pedidos urgentes hoy." |
| Recontar | "Le pedimos a Carlos volver a contar Cerveza Club. Te avisaremos cuando termine." |

## 16. Implementación v1.2.0: PWA de empleado y reportes

La misma PWA de [`app/`](../app/) atiende a ambos roles sin duplicar diseño ni build. El login es único; al entrar, la app consulta `user.role` y configura pestañas y pantalla inicial.

### 16.1 Empleado · Conteo

- **Cabecera**: saludo, sucursal y fecha de negocio, con avatar para **Mi cuenta** y botón de actualizar.
- **Tarjeta hero** oscura con el progreso del día: Apertura (`Lista` / `Pendiente`), Entradas (`N hoy`) y Cierre (`Listo` / `Pendiente`).
- **Tres tarjetas de acción**:
  - **Apertura**: se deshabilita si ya existe apertura sellada hoy.
  - **Entrada**: siempre disponible; admite proveedor, factura/remisión y notas.
  - **Cierre**: se habilita solo si hay apertura hoy; incluye campo de **merma** por producto.
- **Hoja de conteo**: buscador por nombre/SKU, cantidad numérica por producto (solo se envían los productos capturados), notas, y botón **Sellar apertura/entrada/cierre**.
- Al sellar, el servidor responde el reporte firmado y la app abre el **detalle con acuse** y el botón de WhatsApp.
- Errores de negocio (`OPENING_REQUIRED`, `REPORT_ALREADY_SEALED`, etc.) se muestran dentro de la hoja y refrescan el estado.

### 16.2 Empleado · Mis envíos

- Filtros **Hoy / 7 días / Todos**.
- Tarjetas con tipo, estado (`Sellado`), fecha/hora, productos y unidades.
- El empleado solo recibe sus propios reportes; nunca ve los de otros empleados.

### 16.3 Gerente · Reportes

- Pestaña dedicada con filtros **Hoy / 7 días / Todos**.
- Agrupación por fecha de negocio; cada tarjeta muestra tipo, empleado, hora, productos y unidades.
- El gerente ve todos los reportes sellados de sus sucursales.

### 16.4 Detalle de reporte, sello y WhatsApp

- **Acuse** verde al recién sellar: "Reporte sellado y guardado en el servidor".
- **Metadatos**: sucursal, fecha, empleado, fecha/hora de sellado, estado y folio corto.
- **Panel WhatsApp** verde con botón **Abrir WhatsApp de {gerente}**. Si hay varios gerentes con teléfono en la sucursal, aparece un selector; si ninguno tiene número, se muestra un aviso claro y el reporte sigue disponible.
- El enlace `https://wa.me/<dígitos>?text=<texto>` abre WhatsApp con el reporte completo prellenado; el usuario solo pulsa Enviar.
- **Copiar texto del reporte** como alternativa.
- **Productos** con cantidad, unidad, merma y notas; totales de unidades y merma.
- **Sello de integridad** con algoritmo, hash completo y, solo para gerente, botón **Verificar sello** que consulta `GET /v1/reports/:id/verify` y muestra "✓ Sello válido" o el detalle de fallo.

### 16.5 Mi cuenta

- Edición del perfil propio mediante `PATCH /v1/me` (nombre, WhatsApp, opt-in de alertas); nunca permite cambiar rol ni sucursales.
- El gerente ve la leyenda **WhatsApp del gerente** y el botón **Estado de WhatsApp** (canal Meta opcional).
- El empleado ve **Tu WhatsApp** (opcional, solo para alertas) y no ve el estado del canal de Meta.
- Cambio de contraseña y cierre de sesión con confirmación.
