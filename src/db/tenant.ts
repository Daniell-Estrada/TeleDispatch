import type { Pool, PoolClient } from "pg";

export type Tx = PoolClient;

/** Non-bypass role every request runs as, so row-level security always applies. */
export const APP_ROLE = "teledispatch_app";

async function inRequestTransaction<T>(
  pool: Pool,
  settings: Record<string, number>,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL ROLE ${APP_ROLE}`);
    for (const [name, value] of Object.entries(settings)) {
      await client.query("SELECT set_config($1, $2, true)", [name, String(value)]);
    }
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Runs one request inside a transaction scoped to a single business (app.business_id). */
export function withBusiness<T>(pool: Pool, businessId: number, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return inRequestTransaction(pool, { "app.business_id": businessId }, fn);
}

/** Runs the pre-tenant lookup of a Telegram user's own memberships (app.telegram_id). */
export function withTelegramId<T>(pool: Pool, telegramId: number, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return inRequestTransaction(pool, { "app.telegram_id": telegramId }, fn);
}
