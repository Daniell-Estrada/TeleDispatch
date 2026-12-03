# 02 - Especificación técnica

## 1. Arquitectura

Aplicación monolítica en TypeScript sobre Bun, con tres capas:

```
Telegram  ->  src/bot (grammY)  ->  src/domain (servicios + repositorios)  ->  PostgreSQL
                                        |                                         ^
                                  src/shared (roles, errores, config)      src/db (pool, tenant, migraciones)
```

- La interfaz es solo Telegram: comandos, botones en línea, formularios por mensajes de texto y notificaciones.
- El backend (`src/domain`) valida, autoriza y persiste. La interfaz no decide permisos.
- PostgreSQL garantiza el aislamiento entre negocios mediante seguridad a nivel de fila (RLS).

## 2. Componentes

| Ruta | Responsabilidad |
| --- | --- |
| `src/main.ts` | Valida la configuración (`BOT_TOKEN`, `DATABASE_URL`, `TELEGRAM_API_ROOT`, `WEBAPP_URL` y `PORT` opcionales) con zod y termina con código 1 si falta algo obligatorio; comprueba la base y el token (`getMe`), publica el menú de comandos y el perfil del bot (`src/bot/profile.ts`: descripción larga y corta, botón de menú por defecto de comandos), levanta el servidor de la Mini App si hay `WEBAPP_URL` y arranca el long polling. |
| `src/web/server.ts` | Servidor HTTP (`Bun.serve`, puerto `PORT`) en el mismo proceso del bot: sirve la Mini App (`src/web/public/index.html`) y `POST /api/me`, que devuelve nombre, rol y negocio del usuario; 401 si la sesión es inválida, 403 si no pertenece a ningún negocio. |
| `src/web/init-data.ts` | Valida el `initData` de la Mini App (cabecera `Authorization: tma <initData>`) con HMAC-SHA256 derivado de `BOT_TOKEN`, según la documentación de Telegram, y rechaza sesiones de más de 24 horas. |
| `src/shared/auth.ts` | Roles, acciones, matriz de permisos (`can`, `assertCan`, `requireStaff`, `requireCustomer`) y errores tipados. |
| `src/domain/auth.ts` | Resuelve un usuario de Telegram a un actor (personal o cliente); rechaza ausencia o ambigüedad. |
| `src/domain/order-state.ts` | Tabla de transiciones permitidas. |
| `src/domain/repositories.ts` | Acceso a datos; toda función recibe `business_id` y filtra por él. |
| `src/domain/services.ts` | Casos de uso; cada servicio comprueba permisos antes de operar. |
| `src/db/tenant.ts` | Ejecuta cada solicitud en una transacción con `app.business_id` y rol `teledispatch_app` (sin bypass de RLS). |
| `src/db/migrate.ts`, `migrate-cli.ts` | Migraciones `up` y `down` desde `db/migrations`. |
| `src/bot/*.ts` | Manejadores grammY por módulo: `business`, `zones`, `staff`, `orders`, `dispatch`, `driver`, `customer`, `reports`; `auth.ts` resuelve el actor por solicitud; `session.ts` descarta la entrada pendiente al recibir un comando y atiende `/cancel`; `notify.ts` avisa al cliente de los cambios de estado cuando el negocio lo activó; `hours.ts` convierte el horario escrito en texto al formato guardado. Al resolver el rol (`/help`, `/start` de un usuario ya registrado) se fija por chat el menú de comandos del rol y el botón "Abrir panel" (Mini App) solo para administrador y empleado; los demás ven el botón de comandos. |

## 3. Servicios y reglas técnicas

- Autorización en la capa de servicio; la tabla `ALLOWED` de `src/shared/auth.ts` es la única fuente de la matriz de roles.
- Las transiciones se aplican en la capa de servicio con la tabla de `order-state.ts` (no en la base de datos); cada transición escribe su evento en la misma transacción.
- Duplicados: índice único parcial en la base de datos (ver documento 03).
- Un domiciliario en un solo negocio: trigger `SECURITY DEFINER` con bloqueo asesor por usuario.
- Notificación al domiciliario: se envía con `sendMessage` tras confirmar la transacción; si el envío falla, la asignación no se revierte (limitación conocida registrada en el ledger).
- El código de confirmación del cliente (`orders.confirmation_code`, 8 caracteres) vincula una cuenta de Telegram al cliente del pedido.
- Las fechas de reportes se interpretan como UTC-5 (según el ledger del todo 12).

## 4. Integraciones

Telegram Bot API a través de grammY y Telegram Mini Apps (`telegram-web-app.js`) servida por el propio proceso. Telegram solo abre Mini Apps por HTTPS: en desarrollo se expone el puerto con un túnel (ngrok) y en producción con un proxy HTTPS. No hay integración con otras aplicaciones ni procesamiento de pagos.

## 5. Tecnologías

Bun, TypeScript (modo estricto), grammY, `pg`, zod, PostgreSQL (RLS, enumeraciones, índices parciales, triggers). Pruebas con `bun test` contra una instancia real de PostgreSQL.

## 6. Configuración y ejecución

Variables: `BOT_TOKEN`, `DATABASE_URL`, y opcionales `TELEGRAM_API_ROOT`, `WEBAPP_URL` (URL `https` pública de la Mini App; vacía la desactiva) y `PORT` (puerto del servidor web, 3000 por defecto); ver `.env.example`. Comandos de `package.json`: `bun run typecheck`, `bun run migrate`, `bun run migrate:down`, `bun test`, `bun run start`.

La foto de perfil del bot (`assets/bot-icon.svg` y su render `assets/bot-icon.png`) se sube una sola vez con `bun scripts/set-bot-photo.ts`, porque Telegram no permite reutilizar fotos de perfil.

Las pruebas borran el esquema `public` (`DROP SCHEMA`). `bun test` carga `.env.test`, que debe apuntar a una base terminada en `_test`; `test/helpers/safety.ts` aborta antes de borrar si la base no termina en `_test`.

## 7. Limitaciones y lo que no está probado (declaración honesta)

- **`bun run start` inicia el bot** (long polling) y se ejecutó contra Telegram real con una sola cuenta de administrador. Quedan sin verificar en Telegram real los flujos de domiciliario y cliente, que requieren otra cuenta.
- **Los manejadores de `src/bot` tienen pruebas automáticas** (`test/bot`) con un cliente simulado contra PostgreSQL real: formularios, botones, avisos al cliente, límite de intentos de código, caída de la base de datos y doble toque. Lo que ve el usuario en un teléfono se verificó a mano solo en los flujos de administrador.
- **Umbrales sin decisión de la SPEC:** el límite de 10 códigos incorrectos en 10 minutos (`src/bot/customer.ts`), el máximo de 20 pedidos listados en reportes y la hora límite de pedidos, que se guarda pero no se aplica.
- Los estados de formularios en memoria (`Map` por usuario) se pierden si el proceso se reinicia.
- La Mini App solo identifica al usuario y muestra su rol; las pantallas de pedidos, despacho, zonas, personal y reportes siguen en el chat. Se verificó en un teléfono real con una cuenta de administrador.
- El botón "Abrir panel" de un chat se actualiza cuando el usuario usa `/help` o `/start`; un cambio de rol no lo actualiza hasta entonces.
- La notificación al domiciliario tras el commit no es transaccional (ver arriba).
- La novedad del domiciliario no vuelve a comprobar la propiedad del pedido dentro de la misma transacción (registrado en el ledger, todo 10).
- Las pruebas comparten una base de datos y llaman a `resetDatabase`, por lo que dependen de que bun ejecute los archivos de forma secuencial (riesgo residual del todo 13).
- No hay pruebas de carga ni de concurrencia más allá de la creación simultánea de negocios (`test/business/business.test.ts`).
