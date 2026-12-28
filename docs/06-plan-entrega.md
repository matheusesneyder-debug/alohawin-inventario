# 06 · Plan de entrega, pruebas y operación

> **Estado real (diciembre 2026, v1.2.0):** el proyecto se adaptó para **uso local**: la computadora central ejecuta PostgreSQL + API Fastify y sirve la PWA; los empleados sellan conteos desde su celular por la red local y el gerente los revisa en **Reportes**; el reporte se comparte por **WhatsApp directo (`wa.me`)** al número del gerente. La PWA cubre ambos roles y las pruebas de integración son 10/10. Los puntos de este plan sobre nube, pedidos sugeridos, offline robusto, fotos y WhatsApp Cloud API automático quedan como evolución/standby. Guía operativa vigente: [`docs/07-pwa-instalacion.md`](07-pwa-instalacion.md).

## 1. Alcance del MVP

Incluye:

- Login usuario/contraseña con roles `EMPLOYEE` y `MANAGER`.
- Catálogo de bebidas, proveedores y sucursal.
- Conteo de apertura, entradas y cierre con app offline.
- Sellado firmado e inmutable con `employee_id` del JWT.
- Auditoría automática apertura vs. cierre anterior.
- Alerta inmediata al jefe por WhatsApp, con el detalle también en la bandeja in-app.
- Dashboard del jefe: resumen, semáforo, tarjetas de pedido, alertas y equipo.
- Pedido sugerido con aprobación y orden generada.
- Auditoría general solicitada por el jefe.
- Historial de precisión por empleado.

Fuera del MVP (fase 2):

- Integración con POS.
- Facturación electrónica o pago a proveedores.
- Pronóstico con estacionalidad avanzada / machine learning.
- Firma con clave en dispositivo + atestación de hardware.
- Multiempresa con aislamiento por tenant.
- Voz o reconocimiento de imágenes para contar.

## 2. Fases y cronograma

| Fase | Semanas | Entregables | Criterio de salida |
|---|---|---|---|
| 0 · Descubrimiento | 1 | Catálogo real, umbrales, zonas horarias, copy validado con un jefe real. | Catálogo cargado y flujo de conteo validado en papel. |
| 1 · Núcleo de conteo | 2–4 | Auth, usuarios, catálogo, sellado firmado, app empleado. | Un empleado sella apertura/entrada/cierre en staging; hash verificable. |
| 2 · Auditoría y alertas | 4–6 | Comparación, alertas, outbox, WhatsApp directo (`wa.me`) para reportes, PWA de empleado y gerente. | Un reporte sellado se comparte por WhatsApp y el gerente lo ve con fecha y sello. |
| 3 · Decisiones | 6–8 | Semáforo, sugerencias, pedidos, auditoría general, centro in-app. | El jefe aprueba un pedido y ve la orden generada. |
| 4 · Robustez | 8–10 | Offline, fotos de evidencia, exportación, observabilidad, hardening. | Pruebas de caos y seguridad superadas. |
| 5 · Piloto | 10–12 | Operación en una sucursal, ajustes de tolerancias y copy, capacitación. | 2 semanas sin pérdida de alertas y con precisión estable. |

## 3. Equipo mínimo

| Rol | Dedicación | Responsabilidad |
|---|---|---|
| Tech lead / backend | 1 FTE | API, base de datos, firma, outbox, WhatsApp. |
| Mobile / PWA | 1 FTE | PWA instalable, offline, UI y guía de instalación. |
| Diseño UI/UX | 0,5 FTE | Prototipo, design system, pruebas con jefe. |
| QA | 0,5 FTE | Plan de pruebas, E2E, regresión. |
| Producto / operaciones | 0,3 FTE | Catálogo, procesos, capacitación, métricas. |

Un equipo de 3–4 personas puede entregar el MVP en 10–12 semanas.

## 4. Criterios de aceptación

### 4.1 Empleado

- [ ] Inicia sesión con su usuario y ve solo su sucursal.
- [ ] Registra apertura, entradas y cierre sin conexión.
- [ ] Al recuperar señal, los reportes se sincronizan sin duplicados.
- [ ] Al sellar, ve el hash corto y "Firmado por {nombre}".
- [ ] No puede editar un reporte sellado.
- [ ] El cierre se bloquea si falta la apertura, con un mensaje claro.

### 4.2 Jefe

- [ ] El Inicio carga en < 2 s con datos cacheados.
- [ ] El semáforo responde al toque y muestra las bebidas del estado elegido.
- [ ] Cada tarjeta de pedido explica el "por qué" con números concretos.
- [ ] Aprobar una sugerencia genera una orden y no se duplica al reintentar.
- [ ] La precisión se muestra con porcentaje, etiqueta y número de descuadres.
- [ ] El jefe entiende los 3 KPIs principales sin capacitación técnica (prueba con 5 usuarios).

### 4.3 Auditoría y alertas

- [ ] Apertura 35 vs. cierre 40 genera alerta `CRITICAL` con "Faltan 5 unidades".
- [ ] El WhatsApp llega con la PWA cerrada y el teléfono bloqueado.
- [ ] Abrir la app muestra la misma alerta en la bandeja, con el mismo texto.
- [ ] No se duplica el WhatsApp si el worker se reintenta.
- [ ] Sin cierre previo, se muestra "No hay cierre de ayer" y no se inventa un descuadre.
- [ ] Las alertas por debajo de `WHATSAPP_MIN_SEVERITY` quedan solo en la app.
- [ ] Un reporte anulado deja de generar alertas y las existentes se descartan con motivo.
- [ ] Un Jefe sin teléfono o con WhatsApp desactivado no bloquea al resto de destinatarios.

### 4.4 Seguridad

- [ ] El `employee_id` no se puede falsificar desde el body.
- [ ] Un jefe no puede ver sucursales no asignadas.
- [ ] Un empleado no puede sellar en otra sucursal.
- [ ] Las contraseñas usan Argon2id y nunca se loguean.
- [ ] Los reportes sellados no se pueden modificar ni borrar.
- [ ] La verificación de firma detecta un byte alterado.

## 5. Estrategia de pruebas

### 5.1 Unitarias

- `compareCounts` y `severityFor` (tabla de casos).
- `buildAlertMessage` y variables de la plantilla de WhatsApp (singular/plural, truncado, multi-bebida).
- `buildSalesSentence` (sin base, base 0, subida, bajada, igual).
- `buildPurchaseSuggestion` (sin historial, stock suficiente, pedido en camino, redondeo por caja).
- `classifyAccuracy` (límites 95/85/70).
- Canonicalización JSON y verificación Ed25519.

### 5.2 Integración (PostgreSQL 16 real)

- Aplicar `schema/schema.sql` y las migraciones en una base limpia.
- Sellar reporte → outbox → auditoría → alerta → `whatsapp_deliveries` → worker (Meta simulado).
- Verificar `SENT` en dry-run y `FAILED` tras agotar reintentos.
- Idempotencia del sello, de la alerta y del WhatsApp (`dedupe_key`).
- Trigger de inmutabilidad y anulación controlada.
- Consultas de vistas con datos de 30 días.

### 5.3 E2E en iPhone

- Instalar la PWA desde Safari con HTTPS y abrirla en `standalone`.
- Login → dashboard → alta y edición de producto → alerta → equipo → cuenta.
- Generar un descuadre y recibir el WhatsApp con la PWA cerrada y el teléfono bloqueado.
- Jefe pide reconteo → la alerta cambia de estado y el equipo puede verla.
- Recargar la app y confirmar que la sesión persiste.
- Probar el shell offline en modo avión.

### 5.4 Caos y carga

- Worker caído 10 minutos → outbox y cola de WhatsApp se procesan sin duplicados al volver.
- Meta con 20% de errores → backoff, `FAILED` controlado y alerta visible en la app.
- FCM con 20% de tokens inválidos → se desactivan y no se reintentan.
- 50 sellados simultáneos en la misma sucursal → una sola apertura/cierre.
- 200 ítems por reporte → p95 < 800 ms.
- 30 días de datos × 1.000 SKUs → dashboard < 1,5 s con índices/vistas.

## 6. Datos y migración

1. Exportar el catálogo actual (Excel/CSV): SKU, nombre, categoría, proveedor, unidades por caja, costo.
2. Definir umbrales iniciales con el jefe:
   - stock crítico;
   - cobertura objetivo (7 días por defecto);
   - lead time del proveedor;
   - tolerancia (0 para botellas caras, 1 para unidades sueltas).
3. Cargar en staging y hacer un conteo real con 3 empleados.
4. Ajustar nombres y categorías para que el lenguaje del panel coincida con el del negocio.
5. Migrar solo el catálogo; el historial de inventario empieza con el primer conteo firmado.

## 7. Capacitación

### Empleados (30 min)

- Por qué el conteo debe ser completo y a la misma hora.
- Cómo registrar cajas vs. unidades.
- Qué hacer si no hay señal.
- Qué significa "sellado" y por qué no se puede editar.
- Cómo registrar mermas.

### Jefe (45 min)

- Leer el semáforo y el resumen sin fórmulas.
- Interpretar "faltan/sobran" sin acusar.
- Aprobar un pedido y ajustar cantidades.
- Resolver una alerta y pedir reconteo.
- Leer la precisión como una señal de apoyo, no de sanción.

Material: guía de 1 página, video de 2 minutos, preguntas frecuentes in-app.

## 8. Operación y soporte

| Actividad | Frecuencia | Responsable |
|---|---|---|
| Revisar outbox pendiente, cola de WhatsApp y errores de Meta | Diario (automático + alerta) | Backend on-call |
| Revisar entregas `FAILED` y credenciales de Meta | Semanal | Backend |
| Revisar tokens FCM inválidos (canal complementario) | Semanal | Backend |
| Backup de PostgreSQL y prueba de restauración | Diario / mensual | Infra |
| Revisar precisión y falsos positivos | Semanal durante el piloto | Producto + jefe |
| Ajustar tolerancias/cobertura | Mensual | Jefe + producto |
| Rotar claves de firma y tokens de Meta | Anual o por incidente | Seguridad |
| Limpiar tokens y datos temporales | Mensual | Backend |

### Alertas operativas

- Outbox pendiente > 5 min.
- Entregas de WhatsApp en `FAILED` > 1% o cola estancada > 10 min.
- Tasa de fallo FCM > 2% (complementario).
- Worker sin heartbeat > 2 min.
- Errores 5xx > 1% durante 5 min.
- Firma inválida detectada.

## 9. Métricas del producto

| Métrica | Objetivo |
|---|---|
| % de cierres con apertura conciliada | > 95% |
| Tiempo sello → WhatsApp (p95) | < 10 s |
| Tasa de entregas WhatsApp `SENT`/`DELIVERED` | > 98% |
| Alertas resueltas en 24 h | > 90% |
| Falsos positivos reportados por el jefe | < 5% |
| Adopción: empleados que sellan 5 días/semana | > 90% |
| Pedidos sugeridos aprobados | > 60% |
| Precisión promedio del equipo | > 90% |
| Tiempo de conteo por turno | < 15 min para 100 SKUs |

## 10. Riesgos del proyecto

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| El catálogo real es caótico o duplicado | Alta | Alto | Fase 0 de limpieza; SKU único; revisión con el jefe. |
| Los empleados no completan el conteo | Media | Alto | Recordatorios, progreso visible, simplicidad, apoyo del jefe. |
| Alertas falsas por tolerancia 0 | Media | Medio | Ajustar tolerancias con datos reales; explicar el cálculo. |
| Plantilla de WhatsApp rechazada o variables mal | Media | Alto | Validar la plantilla en Meta antes del piloto; prueba dry-run y real. |
| Token de Meta vencido o revocado | Media | Alto | Token permanente, monitoreo de entregas `FAILED`, rotación documentada. |
| El dueño silencia WhatsApp o cambia de número | Media | Alto | Verificar el número en el piloto; alerta in-app como respaldo. |
| FCM bloqueado por el fabricante | Baja | Medio | Canal in-app y WhatsApp como respaldo; verificación de tokens. |
| Mala señal en el almacén | Alta | Medio | Offline-first, sync idempotente, indicador claro. |
| Resistencia del equipo a la "vigilancia" | Media | Alto | Comunicar que mide proceso, no personas; tono de apoyo; no usar para sanciones automáticas. |
| Costos cloud inesperados | Baja | Bajo | Presupuesto, alertas de facturación, instancias pequeñas; WhatsApp cobra por conversación. |
| Pérdida de la clave de firma | Baja | Alto | Secret Manager, backup seguro, rotación con `signing_key_id`. |

## 11. Decisiones que necesitan validación del negocio

1. ¿Un empleado por turno o varios empleados cuentan secciones distintas?
   - El modelo actual permite un solo `OPENING`/`CLOSING` por sucursal/día, pero las líneas podrían dividirse por sección en fase 2.
2. ¿Se deben registrar mermas? Si no, la venta estimada puede incluir producto roto o vencido.
3. ¿La tolerancia es 0 para todas las bebidas o depende del valor?
4. ¿Qué horario se considera "apertura" y "cierre"? ¿Se bloquea el conteo fuera de ventana?
5. ¿El jefe quiere recibir WhatsApp fuera de horario para alertas críticas?
6. ¿Se permite anular un reporte sellado? ¿Quién autoriza y con qué motivo?
7. ¿La auditoría general reemplaza el stock del sistema o solo se compara?
8. ¿Se requiere integración con proveedores (email/WhatsApp) en el MVP?
9. ¿Qué número de WhatsApp del negocio se usará como remitente y quién paga las conversaciones?

## 12. Definición de "terminado" (DoD)

- Código typechecked, lint sin errores, tests unitarios e integración en verde.
- Migración aplicada en staging y producción con backup.
- Función de firma verificada con la clave pública.
- PWA instalada desde Safari en el iPhone, en modo `standalone`.
- WhatsApp real probado con la PWA cerrada y el teléfono bloqueado.
- Plantilla de Meta aprobada y token permanente configurado.
- Documentación de API, runbook y guía de instalación actualizados.
- Capacitación realizada y material entregado.
- Métricas y alertas operativas activas.
- Aprobación del jefe en el piloto.
