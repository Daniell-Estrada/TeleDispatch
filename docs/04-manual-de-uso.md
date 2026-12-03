# 04 - Manual de uso (flujos de Telegram por rol)

Este manual describe los comandos y botones que existen en `src/bot`. Estado actual: `bun run start` inicia el bot y se verificó en Telegram real (Android, por adb) `/start`, `/help`, `/zones`, `/confirm` y el alta de negocio y zonas. Los demás flujos están cubiertos por pruebas automáticas con un cliente simulado. Los mensajes citados son los que aparecen en el código.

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

## Administrador

1. **Crear el negocio**: enviar `/start`. El bot pregunta nombre, dirección y contacto (teléfono o usuario) y responde que el negocio fue creado y que el usuario es su administrador.
2. **Editar el negocio**: `/business` muestra el resumen con botones para nombre, dirección, contacto, horario, hora límite (formato `HH:MM`) y "Avisos de estado". El horario se escribe como `lun-vie 08:00-18:00, sab 09:00-13:00` (también se acepta un objeto JSON). "Avisos de estado" activa o desactiva dos cosas a la vez: la consulta `/status` del cliente y el aviso automático que el bot le envía cuando cambia el estado de su pedido. La hora límite se guarda y se muestra, pero hoy no bloquea pedidos.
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
4. Si el negocio activó los avisos, el bot escribe al cliente "Tu pedido #N ahora está ..." en cada cambio de estado (preparación, listo, asignado, en camino, entregado, cancelado). Si el cliente bloqueó el bot, la acción del personal no se ve afectada.
5. Para evitar adivinar códigos, tras 10 códigos incorrectos en 10 minutos el bot deja de responder a ese usuario durante el resto de la ventana. El contador está en memoria y se reinicia al reiniciar el bot.

## Comportamiento común

- Cualquier comando nuevo descarta la entrada pendiente de otro flujo, así un texto no se interpreta en el flujo equivocado.
- Si un valor es inválido (hora, tarifa, id, fechas, JSON), el bot explica el error y sigue esperando la respuesta; `/cancel` sale.
- Los botones de acciones de un solo uso se retiran al pulsarlos, para evitar dobles toques.
- Los formularios largos (alta del negocio, `/neworder`) muestran el avance ("Paso 2 de 7").
- Si un rol usa un comando que no le corresponde, el aviso de permiso remite a `/help`.
- Las tarifas se muestran con formato de moneda (`$3.000`).
- Un usuario sin negocio que usa un comando de staff recibe una guía hacia `/confirm` o `/start`.
- Un error inesperado no detiene el bot: se registra en consola y el usuario recibe un aviso.

## Estados del pedido

recibido, en preparación, listo para recoger, asignado a un domiciliario, en camino, entregado, cancelado.

## Pendiente de verificación

Probado en Telegram real con una sola cuenta (administrador): alta del negocio, zonas y tarifas, `/neworder` completo, `/dispatch` (avanzar y cancelar), `/reports` y `/cancel`. Sin probar en Telegram real por falta de una segunda cuenta: domiciliario (`/deliveries`, novedades), cliente (`/confirm`, `/status`, avisos automáticos) y la notificación de asignación. Esos flujos solo tienen pruebas automáticas con un cliente simulado (ver casos manuales PM-01 a PM-06 en el documento 05).
