import type { Pool } from "pg";
import { createPool } from "../../src/db";
import { migrateUp } from "../../src/db/migrate";
import { assertTestDatabase } from "../helpers/safety";
import type { CustomerActor, StaffActor } from "../../src/shared/auth";

export function testPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL must point to a real PostgreSQL for auth tests");
  assertTestDatabase(url);
  return createPool(url);
}

export async function resetDatabase(pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ name: string }>("SELECT current_database() AS name");
  assertTestDatabase(`postgres://localhost/${rows[0]!.name}`);
  await pool.query("DROP SCHEMA public CASCADE");
  await pool.query("CREATE SCHEMA public");
  await migrateUp(pool);
}

let nextTelegramId = 1_000;

async function id(pool: Pool, sql: string, params: unknown[] = []): Promise<number> {
  const { rows } = await pool.query<{ id: number }>(sql, params);
  return rows[0]!.id;
}

async function member(pool: Pool, businessId: number, role: "admin" | "employee" | "driver") {
  const telegramId = nextTelegramId++;
  const userId = await id(pool, "INSERT INTO users (telegram_id) VALUES ($1) RETURNING id", [telegramId]);
  const membershipId = await id(
    pool,
    "INSERT INTO memberships (business_id, user_id, role) VALUES ($1, $2, $3) RETURNING id",
    [businessId, userId, role],
  );
  const staff: StaffActor = { kind: "staff", userId, membershipId, businessId, role };
  return { telegramId, staff };
}

export async function seedTenant(pool: Pool, name: string) {
  const businessId = await id(pool, "INSERT INTO businesses (name, address) VALUES ($1, 'Calle 1') RETURNING id", [name]);
  const zoneId = await id(pool, "INSERT INTO zones (business_id, name) VALUES ($1, 'Centro') RETURNING id", [businessId]);
  const rateRuleId = await id(pool, "INSERT INTO rate_rules (zone_id, fee) VALUES ($1, 3000) RETURNING id", [zoneId]);
  const admin = await member(pool, businessId, "admin");
  const employee = await member(pool, businessId, "employee");
  const driver = await member(pool, businessId, "driver");
  const otherDriver = await member(pool, businessId, "driver");
  const driverId = await id(pool, "INSERT INTO drivers (membership_id) VALUES ($1) RETURNING id", [driver.staff.membershipId]);
  const otherDriverId = await id(pool, "INSERT INTO drivers (membership_id) VALUES ($1) RETURNING id", [otherDriver.staff.membershipId]);
  const customerTelegramId = nextTelegramId++;
  const customerId = await id(
    pool,
    "INSERT INTO customers (business_id, telegram_id, name) VALUES ($1, $2, 'Ana') RETURNING id",
    [businessId, customerTelegramId],
  );
  const otherCustomerId = await id(
    pool,
    "INSERT INTO customers (business_id, telegram_id, name) VALUES ($1, $2, 'Beto') RETURNING id",
    [businessId, nextTelegramId++],
  );
  const orderId = await id(
    pool,
    `INSERT INTO orders (business_id, customer_id, zone_id, items, address, payment_method, fee, created_by)
     VALUES ($1, $2, $3, '2 pizzas', 'Calle 5', 'cash', 3000, $4) RETURNING id`,
    [businessId, customerId, zoneId, admin.staff.userId],
  );
  await pool.query(
    "INSERT INTO order_events (order_id, business_id, actor_user_id, to_state) VALUES ($1, $2, $3, 'received')",
    [orderId, businessId, admin.staff.userId],
  );
  const customer: CustomerActor = { kind: "customer", customerId, businessId };
  const otherCustomer: CustomerActor = { kind: "customer", customerId: otherCustomerId, businessId };
  return {
    businessId, zoneId, rateRuleId, driverId, otherDriverId, customerId, otherCustomerId, orderId,
    customerTelegramId, customer, otherCustomer,
    admin, employee, driver, otherDriver,
  };
}

const SNAPSHOT_QUERIES: Record<string, string> = {
  businesses: "SELECT * FROM businesses WHERE id = $1 ORDER BY id",
  zones: "SELECT * FROM zones WHERE business_id = $1 ORDER BY id",
  rate_rules: "SELECT r.* FROM rate_rules r JOIN zones z ON z.id = r.zone_id WHERE z.business_id = $1 ORDER BY r.id",
  memberships: "SELECT * FROM memberships WHERE business_id = $1 ORDER BY id",
  drivers: "SELECT d.* FROM drivers d JOIN memberships m ON m.id = d.membership_id WHERE m.business_id = $1 ORDER BY d.id",
  customers: "SELECT * FROM customers WHERE business_id = $1 ORDER BY id",
  orders: "SELECT * FROM orders WHERE business_id = $1 ORDER BY id",
  order_events: "SELECT * FROM order_events WHERE business_id = $1 ORDER BY id",
};

export async function snapshot(pool: Pool, businessId: number): Promise<Record<string, unknown[]>> {
  const result: Record<string, unknown[]> = {};
  for (const [table, sql] of Object.entries(SNAPSHOT_QUERIES)) {
    result[table] = (await pool.query(sql, [businessId])).rows;
  }
  return result;
}
