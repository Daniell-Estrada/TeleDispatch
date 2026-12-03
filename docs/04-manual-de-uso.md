# 04 - Manual de uso (Mini App y comandos de Telegram)

Este manual describe la Mini App **TeleDispatch** y los comandos de respaldo en `src/bot`. La Mini App es la interfaz principal: se abre desde el botón "Abrir panel" del chat o por enlace directo y muestra pantallas por rol (administrador, empleado, domiciliario, cliente). `bun run start` inicia el bot y se verificó en Telegram real (Android, por adb) con dos cuentas físicas: administrador en teléfono y domiciliario/cliente en tablet. Los flujos probados: alta del negocio, zonas y tarifas, registro y despacho de pedidos, entregas con novedades, confirmación y estado del cliente, reportes con filtros, y avisos automáticos al cliente.

## Comandos disponibles

| Comando | Rol | Archivo |
| --- | --- | --- |
| `/start` | Cualquier usuario sin negocio (crea el negocio); usuarios existentes reciben un saludo | `src/bot/business.ts` |
| `/business` | Administrador | `src/bot/business.ts` |
| `/zones` | Administrador | `src/bot/zones.ts` |
| `/staff` | Administrador | `src/bot/staff.ts` |
| `/neworder` | Administrador y empleado | `src/bot/orders.ts` |
| `/help` | Cualquiera; muestra los comandos según el rol | `src/bot/business.ts` |
| `/cancel` | Cualquiera; descarta lo que esté pendiente (formulario, edición, novedad, fechas) | `src/bot/session.ts` |
| `/dispatch` | Administrador y empleado | `src/bot/dispatch.ts` |
| `/deliveries` | Domiciliario | `src/bot/driver.ts` |
| `/confirm <código>` | Cliente | `src/bot/customer.ts` |
| `/status <código>` | Cliente | `src/bot/customer.ts` |
| `/reports` | Administrador | `src/bot/reports.ts` |

## Administrador (Mini App)

La Mini App muestra seis tarjetas de acción en la pestaña **Inicio** (KPIs de pedidos por preparar, por asignar y en ruta, y domiciliarios activos) y un botón destacado **Registrar pedido**. La pestaña **Despacho** filtra por etapa y permite avanzar, cancelar y asignar con confirmación. Las pestañas de **Más** dan acceso a:

- **Zonas y tarifas**: crear zona, renombrar, fijar tarifa, activar/desactivar. Una zona desactivada o sin tarifa muestra "sin cobertura" y no admite pedidos.
- **Personal**: vincular empleado o domiciliario con su id de Telegram; activar/desactivar domiciliarios.
- **Mi negocio**: editar nombre, dirección, contacto, horario (`lun-vie 08:00-18:00`), hora límite y activar avisos al cliente (pone `customer_status_enabled` y envía notificaciones al cliente en cada cambio de estado).
- **Reportes**: filtros por estado, domiciliario, zona y rango de fechas; barras por estado y domiciliario; lista de pedidos.

Los comandos `/business`, `/zones`, `/staff`, `/reports`, `/neworder`, `/dispatch` siguen disponibles como respaldo en el chat.

## Empleado (Mini App)

La Mini App muestra dos tarjetas: **Nuevo pedido** y **Despacho**. El formulario de nuevo pedido recorre cliente (nombre, teléfono), productos, notas, dirección, zona (tarjetas con tarifa y cobertura) y método de pago (Efectivo, Transferencia, Datáfono). En el resumen se confirma y se genera el código para el cliente. El despacho tiene filtros por etapa, botones para avanzar, cancelar (con confirmación) y asignar con selector de domiciliario y confirmación.

## Domiciliario (Mini App)

La pantalla **Mis entregas** lista solo los pedidos asignados, con la dirección, productos, domicilio y método de pago. Botones: **Salí a entregar**, **Marcar entregado**, **Abrir en mapas** y **Reportar novedad** (formulario inline). Auto-actualización cada 30 s con indicador de hora.

## Cliente (Mini App)

Pantalla **Mi pedido**: introduce el código del pedido. Muestra productos, dirección, domicilio y botón **Confirmar pedido**. Botón **Consultar estado**: si el negocio activó avisos, muestra el paso actual (recibido, en preparación, listo, asignado, en camino, entregado); si no, avisa "El negocio no tiene habilitada la consulta de estado." El límite de 10 códigos incorrectos en 10 minutos también se aplica en la Mini App.

## Comportamiento común (Mini App y chat)

- Los comandos de chat descartan entrada pendiente; en la Mini App cada acción tiene su propia pantalla y los botones se deshabilitan mientras se procesa.
- Validaciones en cliente y servidor; errores se muestran con aviso nativo de Telegram.
- Las tarifas se muestran con formato COP (`$3.000`).
- Un usuario sin negocio en la Mini App ve su id de Telegram para compartirlo con el administrador, y tarjetas para ingresar código de pedido o registrar su negocio.
- Los formularios muestran avance y barra fija con el total del domicilio.
- Auto-actualización cada 30 s en Despacho y Mis entregas, con indicador de última actualización.
- Botón **Abrir mapa** abre la dirección en Google Maps.
- `prefers-reduced-motion` y tema claro/oscuro de Telegram respetados.
- Un error inesperado no detiene el bot ni la Mini App: se registra en consola y se muestra un aviso.

## Estados del pedido

recibido → en preparación → listo para recoger → asignado → en camino → entregado (y cancelado desde cualquier estado no final).

Los nombres en la Mini App: Recibido, En preparación, Listo para recoger, Asignado, En camino, Entregado, Cancelado.

## Verificación en dispositivo

Probado en Telegram real con dos cuentas (administrador en teléfono y domiciliario/cliente en tablet): alta del negocio, zonas y tarifas, `/neworder` completo, `/dispatch` (avanzar, cancelar y asignar), `/reports` y `/cancel`. Los flujos de domiciliario (`/deliveries`, novedades), cliente (`/confirm`, `/status`, avisos automáticos) y la notificación de asignación se verificaron en la Mini App con dos dispositivos físicos. Los casos manuales PM-01 a PM-07 del documento 05 están ejecutados.
