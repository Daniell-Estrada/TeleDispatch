# 04 - Manual de uso (flujos de Telegram por rol)

Este manual describe los comandos y botones que existen en `src/bot`. Estado actual: los manejadores están implementados pero **no se han ejecutado contra Telegram real** y `bun run start` todavía no inicia el bot (ver documento 02, sección 7). Los mensajes citados son los que aparecen en el código.

## Comandos disponibles

| Comando | Rol | Archivo |
| --- | --- | --- |
| `/start` | Cualquier usuario sin negocio (crea el negocio); usuarios existentes reciben un saludo | `src/bot/business.ts` |
| `/business` | Administrador | `src/bot/business.ts` |
| `/zones` | Administrador | `src/bot/zones.ts` |
| `/staff` | Administrador | `src/bot/staff.ts` |
| `/neworder` | Administrador y empleado | `src/bot/orders.ts` |
| `/cancel` | Quien tenga un formulario de pedido abierto | `src/bot/orders.ts` |
| `/dispatch` | Administrador y empleado | `src/bot/dispatch.ts` |
| `/deliveries` | Domiciliario | `src/bot/driver.ts` |
| `/confirm <código>` | Cliente | `src/bot/customer.ts` |
| `/status <código>` | Cliente | `src/bot/customer.ts` |
| `/reports` | Administrador | `src/bot/reports.ts` |

## Administrador

1. **Crear el negocio**: enviar `/start`. El bot pregunta nombre, dirección y contacto (teléfono o usuario) y responde que el negocio fue creado y que el usuario es su administrador.
2. **Editar el negocio**: `/business` muestra el resumen con botones para nombre, dirección, contacto, horario (JSON), hora límite (formato `HH:MM`) y "Avisos de estado" (activa o desactiva la consulta de estado del cliente).
3. **Zonas y tarifas**: `/zones` muestra las zonas con botones para crear una zona, renombrarla, fijar su tarifa y activarla o desactivarla.
4. **Personal**: `/staff` ofrece "Vincular empleado", "Vincular domiciliario" (se envía el id numérico de Telegram) y "Ver domiciliarios", donde se activa o desactiva cada uno.
5. **Reportes**: `/reports` muestra conteos por estado y por domiciliario, con botones de filtro por estado, domiciliario y zona, "Rango de fechas" (enviar `AAAA-MM-DD AAAA-MM-DD`) y "Quitar filtros".
6. Además puede usar `/neworder` y `/dispatch` como el empleado.

## Empleado

1. **Registrar un pedido**: `/neworder`. El bot pregunta, en orden: nombre del cliente, teléfono, productos, dirección, zona (botones con las zonas activas; muestra la tarifa o "Esa zona no tiene cobertura"), notas (`-` si no hay) y método de pago. Muestra el resumen con los botones **Confirmar** y **Cancelar**. Solo al confirmar se guarda el pedido, en estado recibido, junto con el código que el cliente debe enviar con `/confirm`. `/cancel` o el botón Cancelar descartan el formulario sin guardar nada.
2. **Despachar**: `/dispatch` lista los pedidos con botones para avanzar un paso, cancelar (con confirmación) y asignar. Al asignar se elige un domiciliario activo y se confirma; reasignar también pide confirmación. El domiciliario recibe una notificación.

## Domiciliario

1. `/deliveries` lista solo los pedidos asignados a él, o "No tienes pedidos asignados.".
2. Botones por pedido: "Salí a entregar" (en camino), "Marcar entregado" y "Reportar novedad" (el bot pide el texto y lo registra como nota sin cambiar el estado).

## Cliente

1. Recibe del negocio el código del pedido.
2. `/confirm <código>` muestra el pedido con el botón "Confirmar pedido"; al pulsarlo el bot responde que el pedido quedó confirmado.
3. `/status <código>` muestra el estado actual en español, o "El negocio no tiene habilitada la consulta de estado de pedidos." si el administrador no activó los avisos.

## Estados del pedido

recibido, en preparación, listo para recoger, asignado a un domiciliario, en camino, entregado, cancelado.

## Pendiente de verificación

Ningún flujo de este manual se ha probado en Telegram real. Antes de la demostración hay que conectar `createBot` a un punto de arranque y ejecutar los pasos con un bot de prueba (ver casos manuales PM-01 a PM-06 en el documento 05).
