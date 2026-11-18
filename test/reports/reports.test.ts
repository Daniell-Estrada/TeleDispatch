import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import * as service from "../../src/domain/services";
import { PermissionDeniedError } from "../../src/shared/auth";
import { resetDatabase, seedTenant, testPool } from "../auth/seed";

type Tenant = Awaited<ReturnType<typeof seedTenant>>;

let pool: Pool;
let a: Tenant;
let b: Tenant;
let secondZoneId: number;
let ids: Record<string, number>;
let sequence = 0;

async function insertOrder(
  tenant: Tenant,
  zoneId: number,
  state: string,
  driverId: number | null,
  createdAt: string,
): Promise<number> {
  sequence += 1;
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO orders (business_id, customer_id, zone_id, items, address, payment_method, fee, state, driver_id, created_by, created_at)
     VALUES ($1, $2, $3, 'cafe', $4, 'cash', 1000, $5, $6, $7, $8) RETURNING id`,
    [tenant.businessId, tenant.customerId, zoneId, `Reporte ${sequence}`, state, driverId, tenant.admin.staff.userId, createdAt],
  );
  return rows[0]!.id;
}

const idsOf = (orders: Array<{ id: number }>) => orders.map((order) => order.id).sort((x, y) => x - y);

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
  a = await seedTenant(pool, "A");
  b = await seedTenant(pool, "B");
  secondZoneId = (
    await pool.query<{ id: number }>("INSERT INTO zones (business_id, name) VALUES ($1, 'Norte') RETURNING id", [a.businessId])
  ).rows[0]!.id;
  ids = {
    oldDelivered: await insertOrder(a, a.zoneId, "delivered", a.driverId, "2026-10-01T12:00:00Z"),
    midDelivered: await insertOrder(a, a.zoneId, "delivered", a.driverId, "2026-11-10T12:00:00Z"),
    midOtherDriver: await insertOrder(a, secondZoneId, "on_the_way", a.otherDriverId, "2026-11-11T12:00:00Z"),
    midReceived: await insertOrder(a, secondZoneId, "received", null, "2026-11-12T12:00:00Z"),
    lateCancelled: await insertOrder(a, a.zoneId, "cancelled", null, "2026-11-20T12:00:00Z"),
    foreign: await insertOrder(b, b.zoneId, "delivered", b.driverId, "2026-11-10T12:00:00Z"),
  };
});

afterAll(async () => {
  await pool.end();
});

const admin = () => a.admin.staff;

describe("filters", () => {
  test("date range returns only orders created inside it", async () => {
    const report = await service.reportOrders(pool, admin(), {
      from: new Date("2026-11-01T00:00:00Z"),
      to: new Date("2026-11-15T00:00:00Z"),
    });

    expect(idsOf(report.orders)).toEqual(
      [ids.midDelivered!, ids.midOtherDriver!, ids.midReceived!].sort((x, y) => x - y),
    );
  });

  test("state returns only orders in that state", async () => {
    const report = await service.reportOrders(pool, admin(), { state: "delivered" });

    expect(idsOf(report.orders)).toEqual([ids.oldDelivered!, ids.midDelivered!]);
  });

  test("driver returns only that driver's orders", async () => {
    const report = await service.reportOrders(pool, admin(), { driverId: a.otherDriverId });

    expect(idsOf(report.orders)).toEqual([ids.midOtherDriver!]);
  });

  test("zone returns only that zone's orders", async () => {
    const report = await service.reportOrders(pool, admin(), { zoneId: secondZoneId });

    expect(idsOf(report.orders)).toEqual([ids.midOtherDriver!, ids.midReceived!]);
  });

  test("driver and date range combine", async () => {
    const report = await service.reportOrders(pool, admin(), {
      driverId: a.driverId,
      from: new Date("2026-11-01T00:00:00Z"),
      to: new Date("2026-11-30T00:00:00Z"),
    });

    expect(idsOf(report.orders)).toEqual([ids.midDelivered!]);
    expect(report.byDriver).toEqual([{ driver_id: a.driverId, count: 1 }]);
  });
});

describe("counts", () => {
  test("counts by state and by driver match the listed rows", async () => {
    const filter = { from: new Date("2026-10-15T00:00:00Z") };
    const report = await service.reportOrders(pool, admin(), filter);

    const tally = <K>(key: (order: (typeof report.orders)[number]) => K) => {
      const counts = new Map<K, number>();
      for (const order of report.orders) counts.set(key(order), (counts.get(key(order)) ?? 0) + 1);
      return counts;
    };
    const byState = tally((order) => order.state);
    const byDriver = tally((order) => order.driver_id);

    expect(report.byState.length).toBe(byState.size);
    for (const row of report.byState) expect(row.count).toBe(byState.get(row.state)!);
    expect(report.byDriver.length).toBe(byDriver.size);
    for (const row of report.byDriver) expect(row.count).toBe(byDriver.get(row.driver_id)!);
    expect(report.byState.reduce((sum, row) => sum + row.count, 0)).toBe(report.orders.length);
  });
});

describe("permissions and isolation", () => {
  test("employee and driver are denied", async () => {
    for (const actor of [a.employee.staff, a.driver.staff]) {
      const error = await service.reportOrders(pool, actor, {}).then(() => null, (e: unknown) => e);
      expect(error).toBeInstanceOf(PermissionDeniedError);
    }
  });

  test("another business's orders never appear", async () => {
    const report = await service.reportOrders(pool, admin(), {});

    expect(report.orders.map((order) => order.id)).not.toContain(ids.foreign!);
    expect(report.orders.every((order) => order.business_id === a.businessId)).toBe(true);
    const own = await service.reportOrders(pool, b.admin.staff, {});
    expect(idsOf(own.orders)).toEqual([b.orderId, ids.foreign!].sort((x, y) => x - y));
  });
});
