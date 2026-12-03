# TeleDispatch: Domiciliarios Eje

Bot de Telegram y Mini App para que cada negocio gestione sus domicilios: zonas y tarifas, personal, registro y despacho de pedidos, entregas del domiciliario, confirmación del cliente y reportes. Cada negocio ve solo sus datos; PostgreSQL lo refuerza con seguridad por fila (RLS).

Proyecto individual de Ingeniería de Software III, Universidad de Caldas (Aplicativo 1: Domiciliarios Eje), desarrollado con Spec-Driven Development y agentes de IA.

## Tecnologías

Bun, TypeScript, grammY, PostgreSQL (`pg`), Zod y Telegram Mini Apps.

## Ejecutar

```sh
bun install
cp .env.example .env   # BOT_TOKEN y DATABASE_URL; WEBAPP_URL opcional
bun run typecheck
bun run migrate
bun run start
```

`start` valida la configuración, comprueba la base de datos y el token (`getMe`), publica el menú y el perfil del bot y hace long polling hasta SIGINT/SIGTERM. Sale con código 1 y un mensaje en español si falta configuración, la base no responde o el token es rechazado.

Si `WEBAPP_URL` tiene una URL HTTPS pública, el mismo proceso sirve la Mini App en `PORT` (3000 por defecto). En desarrollo basta un túnel, por ejemplo `ngrok http 3000`.

`TELEGRAM_API_ROOT` es opcional y apunta el bot a otro servidor de la API de Telegram (por ejemplo, un stub en las pruebas).

## Pruebas

```sh
createdb domiciliarios_test   # la base de pruebas debe terminar en _test
bun test
```

`.env.test` define `DATABASE_URL` de la base de pruebas. Las pruebas borran y recrean el esquema y abortan si el nombre de la base no termina en `_test`. Algunas pruebas lanzan `bun` como subproceso, así que debe estar en el `PATH`.

Última ejecución (2026-12-03): 249 pruebas, 0 fallos, 22 archivos.

## Documentación

| Documento | Contenido |
| --- | --- |
| [01 Especificación funcional](docs/01-especificacion-funcional.md) | Actores, módulos, historias, reglas y criterios de aceptación |
| [02 Especificación técnica](docs/02-especificacion-tecnica.md) | Arquitectura, componentes, seguridad y limitaciones |
| [03 Modelo de datos](docs/03-modelo-de-datos.md) | Tablas, índices, RLS, triggers y migraciones |
| [04 Manual de uso](docs/04-manual-de-uso.md) | Comandos y pantallas de la Mini App por rol |
| [05 Plan de pruebas](docs/05-plan-de-pruebas.md) | Trazabilidad criterio-prueba y casos manuales |
| [06 Evidencia de agentes de IA](docs/06-evidencia-agentes-ia.md) | Registro de uso de los agentes |
