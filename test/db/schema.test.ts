import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { createPool } from "../../src/db";
import { migrateDown, migrateUp } from "../../src/db/migrate";
import { assertTestDatabase } from "../helpers/safety";

const EXPECTED_TABLES = [
  "businesses", "users", "memberships", "zones", "rate_rules",
  "drivers", "customers", "orders", "order_events",
];

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL must point to a real PostgreSQL for db tests");
assertTestDatabase(databaseUrl);

let pool: Pool;

async function tables(): Promise<string[]> {
  const { rows } = await pool.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
  );
  return rows.map((row) => row.table_name);
}

async function expectUniqueViolation(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect((error as { code?: string } | null)?.code).toBe("23505");
}

beforeAll(async () => {
  pool = createPool(databaseUrl);
  await pool.query("DROP SCHEMA public CASCADE");
  await pool.query("CREATE SCHEMA public");
  await migrateUp(pool);
});

afterAll(async () => {
  await pool.end();
});

async function scalar(sql: string, params: unknown[] = []): Promise<number> {
  const { rows } = await pool.query<{ id: string }>(sql, params);
  return Number(rows[0]!.id);
}

async function seedBusiness(name: string) {
  const businessId = await scalar(
    "INSERT INTO businesses (name, address) VALUES ($1, 'Calle 1') RETURNING id", [name],
  );
  const userId = await scalar(
    "INSERT INTO users (telegram_id) VALUES ((random() * 1e12)::bigint) RETURNING id",
  );
  const zoneId = await scalar(
    "INSERT INTO zones (business_id, name) VALUES ($1, 'Centro') RETURNING id", [businessId],
  );
  const customerId = await scalar(
    "INSERT INTO customers (business_id, telegram_id, name) VALUES ($1, 1, 'Ana') RETURNING id", [businessId],
  );
  return { businessId, userId, zoneId, customerId };
}

describe("schema", () => {
  test("migrations create every table", async () => {
    const present = await tables();
    for (const table of EXPECTED_TABLES) expect(present).toContain(table);
  });

  test("zone name is unique per business", async () => {
    const { businessId } = await seedBusiness("Zonas");
    await expectUniqueViolation(
      pool.query("INSERT INTO zones (business_id, name) VALUES ($1, 'Centro')", [businessId]),
    );
    const other = await scalar("INSERT INTO businesses (name, address) VALUES ('Otro', 'x') RETURNING id");
    await pool.query("INSERT INTO zones (business_id, name) VALUES ($1, 'Centro')", [other]);
  });

  test("membership is unique per user and business", async () => {
    const { businessId, userId } = await seedBusiness("Membresias");
    await pool.query("INSERT INTO memberships (business_id, user_id, role) VALUES ($1, $2, 'admin')", [businessId, userId]);
    await expectUniqueViolation(
      pool.query("INSERT INTO memberships (business_id, user_id, role) VALUES ($1, $2, 'driver')", [businessId, userId]),
    );
  });

  test("duplicate non-cancelled order in the same minute is rejected", async () => {
    const { businessId, userId, zoneId, customerId } = await seedBusiness("Pedidos");
    const insert = (state: string) =>
      pool.query(
        `INSERT INTO orders (business_id, customer_id, zone_id, items, address, payment_method, fee, state, created_by, created_at)
         VALUES ($1, $2, $3, '2 pizzas', 'Cra 5 #10', 'cash', 3000, $4, $5, '2026-01-01T10:00:20Z')`,
        [businessId, customerId, zoneId, state, userId],
      );
    await insert("received");
    await expectUniqueViolation(insert("received"));
    await insert("cancelled");
  });

  test("rollback removes every table", async () => {
    const reverted = await migrateDown(pool);
    expect(reverted.length).toBeGreaterThan(0);
    const left = await tables();
    for (const table of EXPECTED_TABLES) expect(left).not.toContain(table);
    await migrateUp(pool);
  });
});
