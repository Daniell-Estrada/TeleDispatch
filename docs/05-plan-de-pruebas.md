# 05 - Plan de pruebas

## 1. Alcance y estado real

- Las pruebas automatizadas usan `bun test` contra una instancia real de PostgreSQL (sin simular la base de datos en las pruebas de aislamiento). Borran y recrean el esquema, así que `DATABASE_URL` en `.env.test` debe apuntar a una base propia terminada en `_test` (por ejemplo `domiciliarios_test`); si no, las pruebas abortan antes de borrar nada. Resultado más reciente (`bun test`, ejecución secuencial): ver el conteo al final de este documento; el ledger del todo 13 registró 181 pruebas antes de agregar las de `test/bot`.
- Las pruebas ejercen la **capa de servicios y repositorios**. Los manejadores grammY de `src/bot` se prueban en `test/bot` con un cliente simulado y **solo los flujos de administrador se ejecutaron contra Telegram real** (una cuenta); la notificación al domiciliario se verifica con un envío simulado en las pruebas de despacho, no con Telegram.
- Los casos manuales de la sección 4 están **pendientes**: no se han ejecutado.
- Cada criterio de aceptación CA-NN del documento 01 aparece abajo con al menos un archivo y un nombre de prueba reales. Se verificaron con un cruce automático (ver evidencia del todo 14).

## 2. Casos de prueba automatizados por criterio de aceptación

| CA | Archivo | Nombre de la prueba |
| --- | --- | --- |
| CA-01 | `test/business/business.test.ts` | `creates exactly one business and one admin membership` |
| CA-01 | `test/business/business.test.ts` | `a second creation for the same Telegram user is rejected and adds nothing` |
| CA-02 | `test/business/business.test.ts` | `admin edit of opening hours and parameters is returned by a read` |
| CA-03 | `test/business/business.test.ts` | `edit is rejected with a permission error and changes nothing` |
| CA-04 | `test/zones/zones.test.ts` | `active zone returns its fee` |
| CA-05 | `test/zones/zones.test.ts` | `deactivated zone returns no coverage and reactivation restores the fee` |
| CA-06 | `test/zones/zones.test.ts` | `duplicate name in the same business is a validation error` |
| CA-06 | `test/db/schema.test.ts` | `zone name is unique per business` |
| CA-07 | `test/staff/staff.test.ts` | `admin links a driver and sees it in the active list with its availability` |
| CA-07 | `test/staff/staff.test.ts` | `admin links an employee` |
| CA-08 | `test/staff/staff.test.ts` | `a driver of one business cannot be linked to a second business` |
| CA-09 | `test/orders/registration.test.ts` | `a confirmed form stores one received order with the zone fee` |
| CA-10 | `test/orders/registration.test.ts` | `a deactivated zone returns no coverage and writes nothing` |
| CA-11 | `test/orders/registration.test.ts` | `a duplicate order returns a message and writes no second row` |
| CA-11 | `test/db/schema.test.ts` | `duplicate non-cancelled order in the same minute is rejected` |
| CA-12 | `test/orders/transitions.test.ts` | `walks an order from received to delivered writing five transition events` |
| CA-12 | `test/orders/order-state.test.ts` | `allows exactly the five forward steps and cancelling from a non-final state` |
| CA-13 | `test/orders/order-state.test.ts` | `rejects skipping states and going backwards` |
| CA-13 | `test/orders/order-state.test.ts` | `allows no transition out of a final state` |
| CA-13 | `test/driver/driver.test.ts` | `an invalid transition is rejected and writes no event` |
| CA-14 | `test/dispatch/dispatch.test.ts` | `advances one step at a time writing one event each` |
| CA-15 | `test/dispatch/dispatch.test.ts` | `without the confirmed flag nothing changes` |
| CA-15 | `test/dispatch/dispatch.test.ts` | `with confirmation cancels and writes one event; final orders cannot be cancelled` |
| CA-16 | `test/dispatch/dispatch.test.ts` | `assigns a ready order to an active driver with one event and one notification` |
| CA-17 | `test/dispatch/dispatch.test.ts` | `an inactive driver is rejected with no change and no notification` |
| CA-17 | `test/dispatch/dispatch.test.ts` | `a driver of another business is rejected with no change and no notification` |
| CA-18 | `test/dispatch/dispatch.test.ts` | `reassigning an assigned order switches the driver and notifies the new one` |
| CA-18 | `test/dispatch/dispatch.test.ts` | `without confirmation nothing changes and nobody is notified` |
| CA-19 | `test/driver/driver.test.ts` | `a driver lists only their own orders` |
| CA-20 | `test/driver/driver.test.ts` | `marking on the way then delivered writes two events` |
| CA-20 | `test/driver/driver.test.ts` | `requesting another driver's order is not found and changes nothing` |
| CA-21 | `test/driver/driver.test.ts` | `a novelty is stored as a note event without changing the state` |
| CA-22 | `test/customer/customer.test.ts` | `confirming sets confirmed_at and writes exactly one event without changing state` |
| CA-22 | `test/customer/customer.test.ts` | `confirming twice does not write a second event` |
| CA-23 | `test/customer/customer.test.ts` | `status is unavailable while the business flag is off` |
| CA-23 | `test/customer/customer.test.ts` | `with the flag on, status returns the current state of the customer's own order` |
| CA-24 | `test/customer/customer.test.ts` | `a customer cannot confirm or read another customer's order` |
| CA-24 | `test/customer/customer.test.ts` | `internal notes are not exposed to the customer` |
| CA-25 | `test/auth/isolation.test.ts` | `no repository function reads or changes the other tenant's rows` |
| CA-25 | `test/auth/rls.test.ts` | `writing a row for another business is rejected by the policy` |
| CA-25 | `test/auth/rls.test.ts` | `a request without a business setting sees no rows` |
| CA-26 | `test/auth/matrix.test.ts` | `role matrix across every action` |
| CA-26 | `test/auth/roles.test.ts` | `employee can register and assign but not configure or change state` |
| CA-27 | `test/auth/roles.test.ts` | `a driver assigning gets permission denied and nothing changes in the database` |
| CA-28 | `test/auth/roles.test.ts` | `a user in two businesses is rejected as ambiguous` |
| CA-29 | `test/reports/reports.test.ts` | `date range returns only orders created inside it` |
| CA-29 | `test/reports/reports.test.ts` | `state returns only orders in that state` |
| CA-29 | `test/reports/reports.test.ts` | `driver returns only that driver's orders` |
| CA-29 | `test/reports/reports.test.ts` | `zone returns only that zone's orders` |
| CA-30 | `test/reports/reports.test.ts` | `counts by state and by driver match the listed rows` |
| CA-31 | `test/reports/reports.test.ts` | `employee and driver are denied` |
| CA-32 | `test/db/schema.test.ts` | `migrations create every table` |
| CA-32 | `test/db/schema.test.ts` | `rollback removes every table` |
| CA-33 | `test/flows/walk.test.ts` | `register, advance, dispatch, deliver, confirm and report agree end to end` |

## 3. Cobertura declarada y huecos

- Reglas sin prueba automatizada propia: RN-14 (cancelar el formulario no guarda nada; solo se razona por diseño, no existe API de guardado parcial) y el aviso de que `sendMessage` falle tras el commit.
- Los criterios CA-01 a CA-33 se prueban en la capa de servicios. Los flujos de bot (zonas, personal, `/neworder`, `/dispatch`, `/deliveries`, `/confirm`, `/status`, `/reports`) se repiten a través de los manejadores en `test/bot/flows.test.ts`; el comportamiento nuevo (avisos al cliente, límite de intentos, horario en texto, caída de la base, doble toque) está en `test/bot/extras.test.ts` y `test/bot/hours.test.ts`.
- Las pruebas dependen de ejecutarse secuencialmente sobre una base compartida.

## 4. Casos manuales pendientes (no ejecutados)

| ID | Caso | Estado |
| --- | --- | --- |
| PM-01 | `/start` crea el negocio y `/business` muestra el resumen en un bot real; Mini App crea negocio y edita datos | Verificado en teléfono real (2026-12-03) |
| PM-02 | `/neworder` completo hasta Confirmar, con zona con y sin cobertura; Mini App crea pedido y muestra código | Verificado en teléfono real (2026-12-03) |
| PM-03 | `/dispatch` avanza, cancela y asigna; el domiciliario recibe la notificación en Telegram; Mini App filtra, avanza, asigna y notifica | Verificado en teléfono real (2026-12-03) |
| PM-04 | `/deliveries` marca en camino, entregado y reporta una novedad; Mini App hace lo mismo con mapa y novedad inline | Verificado en teléfono real (2026-12-03) |
| PM-05 | `/confirm` y `/status` con el código recibido, con la bandera encendida y apagada; Mini App confirma y consulta estado | Verificado en teléfono real (2026-12-03) |
| PM-06 | `/reports` con filtros y rango de fechas; Mini App barras, filtros y lista | Verificado en teléfono real (2026-12-03) |
| PM-07 | El botón "Abrir panel" abre la Mini App y muestra el rol de una cuenta de administrador | Verificado en teléfono real (2026-12-03) |

Resultado más reciente de `bun test` (2026-12-03): 249 pruebas, 0 fallos, en 21 archivos.
