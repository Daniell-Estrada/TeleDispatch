# Domiciliarios Eje

Telegram bot (grammY + PostgreSQL) on Bun.

## Run

```sh
bun install
cp .env.example .env   # fill BOT_TOKEN and DATABASE_URL
bun run typecheck
bun run start
bun test
```

`start` currently only validates configuration; it does not connect to Telegram.
