# 01 - Especificación funcional: Domiciliarios Eje

Aplicativo de gestión de domicilios que opera únicamente por Telegram. Cada negocio ve solo sus propios pedidos, zonas, domiciliarios y reportes.

## 1. Actores

| Actor | Descripción | Acciones permitidas (matriz real en `src/shared/auth.ts`) |
| --- | --- | --- |
| Administrador (`admin`) | Dueño o responsable del negocio | `configure`, `register_order`, `assign_order`, `change_order_state`, `read_orders` |
| Empleado (`employee`) | Vendedor que registra y despacha | `register_order`, `assign_order`, `read_orders` |
| Domiciliario (`driver`) | Repartidor vinculado a un único negocio | `change_order_state`, `read_orders` (solo pedidos asignados a él) |
| Cliente (`customer`) | Quien recibe el pedido; entra con un código | `confirm_order`, `read_orders` (solo sus pedidos) |

Nota: avanzar el pedido, cancelarlo, asignarlo y reasignarlo (comando `/dispatch`) exigen la acción `assign_order`, que tienen el administrador y el empleado. Configurar el negocio, las zonas, el personal y los reportes exige `configure` (solo administrador). El domiciliario cambia estados con `change_order_state`, restringido a los pedidos que tiene asignados.

## 2. Módulos

1. Configuración del negocio (`/start`, `/business`).
2. Zonas y tarifas (`/zones`).
3. Personal y domiciliarios (`/staff`).
4. Registro de pedidos (`/neworder`).
5. Avance, cancelación y despacho (`/dispatch`).
6. Domiciliario: pedidos y estados (`/deliveries`).
7. Cliente: confirmación y consulta de estado (`/confirm`, `/status`).
8. Historial y reportes (`/reports`).
9. Autenticación, roles y aislamiento entre negocios (transversal).

## 3. Historias de usuario

| ID | Historia |
| --- | --- |
| HU-01 | Como administrador quiero crear mi negocio con `/start` para empezar a operar. |
| HU-02 | Como administrador quiero editar nombre, dirección, contacto, horario, hora límite y aviso de estado al cliente. |
| HU-03 | Como administrador quiero crear zonas con tarifa y desactivarlas para controlar la cobertura. |
| HU-04 | Como administrador quiero vincular empleados y domiciliarios y activarlos o desactivarlos. |
| HU-05 | Como empleado quiero registrar un pedido y ver la tarifa antes de confirmar. |
| HU-06 | Como administrador o empleado quiero avanzar el pedido, cancelarlo con confirmación y asignarlo a un domiciliario activo. |
| HU-07 | Como domiciliario quiero ver solo mis pedidos, marcarlos en camino o entregados y reportar novedades. |
| HU-08 | Como cliente quiero confirmar mi pedido con un código y, si el negocio lo permite, consultar su estado. |
| HU-09 | Como administrador quiero consultar historial y conteos por fecha, estado, domiciliario y zona. |
| HU-10 | Como dueño de un negocio quiero que ningún otro negocio vea mis datos. |

## 4. Reglas de negocio

| ID | Regla |
| --- | --- |
| RN-01 | Un usuario de Telegram pertenece a exactamente un negocio; la ambigüedad se rechaza. |
| RN-02 | Estados exactos: `received`, `in_preparation`, `ready_for_pickup`, `assigned`, `on_the_way`, `delivered`, `cancelled`. |
| RN-03 | Transiciones válidas: received a in_preparation a ready_for_pickup a assigned a on_the_way a delivered, y cualquier estado no final a cancelled. No se saltan estados ni se retrocede. |
| RN-04 | Cada transición escribe un evento en `order_events` (quién, cuándo, estado anterior y nuevo) en la misma transacción. |
| RN-05 | Cancelar y reasignar exigen un paso de confirmación. |
| RN-06 | No se asigna un pedido a un domiciliario inactivo ni de otro negocio. |
| RN-07 | Un domiciliario pertenece a un solo negocio (trigger en la base de datos). |
| RN-08 | Un pedido duplicado (mismo negocio, cliente, dirección y minuto, no cancelado) se rechaza con un mensaje. |
| RN-09 | Una zona desactivada, o sin tarifa, no tiene cobertura y no admite pedidos. |
| RN-10 | El nombre de una zona es único por negocio. |
| RN-11 | La confirmación del cliente fija `confirmed_at` y escribe un evento con `to_state` nulo; no cambia el estado. |
| RN-12 | La novedad del domiciliario se guarda como nota (evento con `to_state` nulo) y no cambia el estado. |
| RN-13 | El estado al cliente solo se muestra si el negocio activó `customer_status_enabled`. |
| RN-14 | El pedido se guarda solo tras el botón Confirmar; cancelar el formulario no guarda nada (no hay API de guardado parcial; verificado únicamente por inspección del código, ver documento 05). |
| RN-15 | El pago se registra solo como texto; no hay procesamiento de pagos, comisión por pedido ni integración con otras aplicaciones. |

## 5. Criterios de aceptación

Cada criterio tiene un ID estable que se referencia en `docs/05-plan-de-pruebas.md`.

| ID | Módulo | Criterio de aceptación |
| --- | --- | --- |
| CA-01 | Negocio | `/start` crea exactamente un negocio y una membresía de administrador. |
| CA-02 | Negocio | La edición de horario y parámetros por el administrador es devuelta por una lectura posterior. |
| CA-03 | Negocio | Un intento de edición por un rol que no es administrador se rechaza y no cambia nada. |
| CA-04 | Zonas | Una zona activa devuelve su tarifa. |
| CA-05 | Zonas | Una zona desactivada devuelve "sin cobertura"; al reactivarla se restaura la tarifa. |
| CA-06 | Zonas | El nombre de zona es único por negocio; un duplicado es un error de validación. |
| CA-07 | Personal | El administrador vincula un domiciliario y aparece en la lista de activos con su disponibilidad. |
| CA-08 | Personal | Un domiciliario de un negocio no puede vincularse a un segundo negocio. |
| CA-09 | Pedidos | Un formulario confirmado guarda un pedido en estado `received` con la tarifa de la zona. |
| CA-10 | Pedidos | Elegir una zona desactivada devuelve "sin cobertura" y no escribe nada. |
| CA-11 | Pedidos | Un pedido duplicado devuelve un mensaje y no escribe una segunda fila. |
| CA-12 | Estados | Recorrer un pedido de `received` a `delivered` escribe cinco eventos de transición. |
| CA-13 | Estados | Una transición inválida (saltar o retroceder) se rechaza sin cambio de estado ni evento. |
| CA-14 | Despacho | El avance se hace un paso a la vez, con un evento por paso. |
| CA-15 | Despacho | Cancelar sin confirmación no cambia nada; con confirmación cancela y escribe un evento. |
| CA-16 | Despacho | Asignar un pedido listo a un domiciliario activo escribe un evento y envía una notificación. |
| CA-17 | Despacho | Asignar a un domiciliario inactivo o de otro negocio se rechaza sin cambio ni notificación. |
| CA-18 | Despacho | Reasignar exige confirmación; con ella cambia el domiciliario y notifica al nuevo. |
| CA-19 | Domiciliario | El domiciliario lista solo sus propios pedidos. |
| CA-20 | Domiciliario | Marcar en camino y luego entregado escribe dos eventos; pedir un pedido ajeno devuelve "no encontrado". |
| CA-21 | Domiciliario | Una novedad se guarda como nota sin cambiar el estado. |
| CA-22 | Cliente | La confirmación fija `confirmed_at` y escribe un solo evento sin cambiar el estado; confirmar dos veces no escribe un segundo evento. |
| CA-23 | Cliente | La consulta de estado respeta la bandera del negocio: no disponible si está apagada, estado actual si está encendida. |
| CA-24 | Cliente | Un cliente no puede confirmar ni leer pedidos de otro cliente y no ve notas internas. |
| CA-25 | Seguridad | Un usuario del negocio A no lee ni modifica filas del negocio B por ninguna función de repositorio ni política RLS. |
| CA-26 | Seguridad | La matriz de roles se cumple para cada acción y cada rol. |
| CA-27 | Seguridad | Un domiciliario que intenta asignar recibe "permiso denegado" y la base de datos no cambia. |
| CA-28 | Seguridad | Un usuario de Telegram con membresías en dos negocios se rechaza como ambiguo. |
| CA-29 | Reportes | Cada filtro (fechas, estado, domiciliario, zona) devuelve solo los pedidos que corresponden. |
| CA-30 | Reportes | Los conteos por estado y por domiciliario coinciden con las filas listadas. |
| CA-31 | Reportes | Solo el administrador consulta reportes; empleado y domiciliario son rechazados. |
| CA-32 | Datos | Las migraciones crean todas las tablas en una base vacía y se revierten limpiamente. |
| CA-33 | Integral | Registrar, avanzar, despachar, entregar, confirmar y reportar es coherente de punta a punta. |

## 6. Fuera de alcance

Comisión por pedido, red compartida de domiciliarios entre negocios, integración con otras aplicaciones, procesamiento de pagos y funciones de equipo. La Mini App de Telegram está implementada como alternativa completa a los comandos: panel administrativo, registro y despacho de pedidos, entregas del domiciliario, y confirmación y estado del cliente.
