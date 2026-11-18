import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { withBusiness } from "../../src/db/tenant";
import * as repo from "../../src/domain/repositories";
import * as service from "../../src/domain/services";
import { resetDatabase, seedTenant, testPool } from "../auth/seed";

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

describe("full delivery walk", () => {
  test("register, advance, dispatch, deliver, confirm and report agree end to end", async () => {
    await service.updateBusiness(pool, a.admin.staff, { customerStatusEnabled: true });
    const form = {
      customerName: "Diana",
      customerPhone: "3001234567",
      items: "3 empanadas",
      address: "Carrera 10 # 5-20",
      zoneId: a.zoneId,
      paymentMethod: "cash",
    };

    const order = await service.submitOrder(pool, a.employee.staff, form);
    expect(order.state).toBe("received");
    expect(Number(order.fee)).toBe(3000);

    const duplicate = await service.submitOrder(pool, a.employee.staff, form).then(() => null, (e: unknown) => e);
    expect(duplicate).not.toBeNull();
    const orderCount = async () =>
      (await pool.query("SELECT count(*)::int AS n FROM orders WHERE business_id = $1 AND address = $2", [a.businessId, form.address]))
        .rows[0].n as number;
    expect(await orderCount()).toBe(1);

    const code = await service.getConfirmationCode(pool, a.employee.staff, order.id);
    const { actor: customer } = await service.linkCustomer(pool, 888_001, code);

    await service.advanceOrder(pool, a.employee.staff, order.id);
    await service.advanceOrder(pool, a.employee.staff, order.id);

    const notified: Array<[number, string]> = [];
    const assigned = await service.dispatchOrder(pool, a.employee.staff, order.id, a.driverId, true, async (telegramId, message) => {
      notified.push([telegramId, message]);
    });
    expect(assigned.state).toBe("assigned");
    expect(assigned.driver_id).toBe(a.driverId);
    expect(notified).toHaveLength(1);
    expect(notified[0]![0]).toBe(a.driver.telegramId);

    expect((await service.listOrders(pool, a.driver.staff)).map((o) => o.id)).toContain(order.id);
    expect((await service.listOrders(pool, a.otherDriver.staff)).map((o) => o.id)).not.toContain(order.id);

    await service.updateDeliveryState(pool, a.driver.staff, order.id, "on_the_way");
    const delivered = await service.updateDeliveryState(pool, a.driver.staff, order.id, "delivered");
    expect(delivered.state).toBe("delivered");

    const confirmed = await service.confirmOrder(pool, customer, order.id);
    expect(confirmed.confirmed_at).not.toBeNull();
    expect(confirmed.state).toBe("delivered");
    expect(await service.getOrderStatus(pool, customer, order.id)).toMatchObject({ available: true, state: "delivered" });

    const events = await withBusiness(pool, a.businessId, (tx) => repo.listOrderEvents(tx, a.businessId, order.id));
    expect(events.filter((event) => event.to_state !== null).map((event) => event.to_state)).toEqual([
      "received", "in_preparation", "ready_for_pickup", "assigned", "on_the_way", "delivered",
    ]);
    expect(events.filter((event) => event.to_state === null && event.from_state === null)).toHaveLength(1);

    const report = await service.reportOrders(pool, a.admin.staff, { driverId: a.driverId, state: "delivered" });
    expect(report.orders.map((o) => o.id)).toEqual([order.id]);
    expect(report.byDriver).toEqual([{ driver_id: a.driverId, count: 1 }]);
    expect(report.byState).toEqual([{ state: "delivered", count: 1 }]);

    const other = await service.reportOrders(pool, b.admin.staff, { state: "delivered" });
    expect(other.orders.map((o) => o.id)).not.toContain(order.id);
  });
});
