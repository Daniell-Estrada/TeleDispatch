import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { withBusiness } from "../../src/db/tenant";
import { resetDatabase, seedTenant, snapshot, testPool } from "./seed";

type Tenant = Awaited<ReturnType<typeof seedTenant>>;

let pool: Pool;
let a: Tenant;
let b: Tenant;

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
  a = await seedTenant(pool, "A");
  b = await seedTenant(pool, "B");
});

afterAll(async () => {
  await pool.end();
});

const TENANT_TABLES = [
  ["businesses", "id"],
  ["memberships", "business_id"],
  ["zones", "business_id"],
  ["customers", "business_id"],
  ["orders", "business_id"],
  ["order_events", "business_id"],
] as const;

describe("row-level security", () => {
  test.each(TENANT_TABLES)("%s: another tenant's rows are invisible and immutable", async (table, key) => {
    const before = await snapshot(pool, b.businessId);
    await withBusiness(pool, a.businessId, async (tx) => {
      const own = await tx.query(`SELECT count(*)::int AS n FROM ${table}`);
      const foreign = await tx.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${key} = $1`, [b.businessId]);
      expect(own.rows[0].n).toBeGreaterThan(0);
      expect(foreign.rows[0].n).toBe(0);
      const change = table === "businesses" ? `UPDATE businesses SET name = 'x' WHERE ${key} = $1` : `DELETE FROM ${table} WHERE ${key} = $1`;
      expect((await tx.query(change, [b.businessId])).rowCount).toBe(0);
    });
    expect(await snapshot(pool, b.businessId)).toEqual(before);
  });

  test("drivers and rate_rules are scoped through their parent", async () => {
    await withBusiness(pool, a.businessId, async (tx) => {
      const drivers = await tx.query("SELECT id FROM drivers");
      expect(drivers.rows.map((r) => r.id).sort()).toEqual([a.driverId, a.otherDriverId].sort());
      const rules = await tx.query("SELECT id FROM rate_rules");
      expect(rules.rows.map((r) => r.id)).toEqual([a.rateRuleId]);
    });
  });

  test("writing a row for another business is rejected by the policy", async () => {
    const error = await withBusiness(pool, a.businessId, (tx) =>
      tx.query("INSERT INTO zones (business_id, name) VALUES ($1, 'Intruso')", [b.businessId]),
    ).then(() => null, (e: unknown) => e);
    expect((error as { code?: string } | null)?.code).toBe("42501");
  });

  test("a request without a business setting sees no rows", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE teledispatch_app");
      const { rows } = await client.query("SELECT count(*)::int AS n FROM orders");
      expect(rows[0].n).toBe(0);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  test("the business setting and role do not leak past the request transaction", async () => {
    await withBusiness(pool, a.businessId, async () => {});
    const { rows } = await pool.query("SELECT current_user AS who, current_setting('app.business_id', true) AS biz");
    expect(rows[0].who).not.toBe("teledispatch_app");
    expect(rows[0].biz ?? "").toBe("");
  });
});
