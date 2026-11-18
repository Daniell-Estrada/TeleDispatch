# Domiciliarios Eje

Telegram bot (grammY + PostgreSQL) on Bun.

## Run

```sh
bun install
cp .env.example .env   # fill BOT_TOKEN and DATABASE_URL
bun run typecheck
bun run migrate
bun run start
bun test
```

`start` validates the configuration, checks the database and the token (`getMe`), then polls Telegram with long polling until SIGINT/SIGTERM, when it stops the bot and closes the pool. It exits with code 1 and a Spanish message on missing configuration, an unreachable database or a rejected token.

`TELEGRAM_API_ROOT` is optional and only used to point the bot at a different Telegram API server (for example a local stub in tests).
