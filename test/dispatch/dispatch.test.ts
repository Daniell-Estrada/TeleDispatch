import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { withBusiness } from "../../src/db/tenant";
import * as repo from "../../src/domain/repositories";
import * as service from "../../src/domain/services";
import { NotFoundError, ValidationError } from "../../src/shared/auth";
import { resetDatabase, seedTenant, snapshot, testPool } from "../auth/seed";

type Tenant = Awaited<ReturnType<typeof seedTenant>>;

let pool: Pool;
let a: Tenant;
let b: Tenant;
let sequence = 0;

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
  a = await seedTenant(pool, "A");
  b = await seedTenant(pool, "B");
});

afterAll(async () => {
  await pool.end();
});

async function readyOrder(tenant: Tenant) {
  sequence += 1;
  const order = await service.registerOrder(pool, tenant.admin.staff, {
    customerId: tenant.customerId, zoneId: tenant.zoneId, items: "1 cafe", address: `Despacho ${sequence}`,
    paymentMethod: "cash", fee: 1000,
  });
  await service.advanceOrder(pool, tenant.employee.staff, order.id);
  await service.advanceOrder(pool, tenant.employee.staff, order.id);
  return order;
}

function events(tenant: Tenant, orderId: number) {
  return withBusiness(pool, tenant.businessId, (tx) => repo.listOrderEvents(tx, tenant.businessId, orderId));
}

function recorder() {
  const calls: Array<[number, string]> = [];
  return {
    calls,
    notify: async (telegramId: number, message: string) => {
      calls.push([telegramId, message]);
    },
  };
}

async function rejection(promise: Promise<unknown>) {
  return promise.then(() => null, (error: unknown) => error);
}

describe("advancement", () => {
  test("advances one step at a time writing one event each", async () => {
    const order = await service.registerOrder(pool, a.admin.staff, {
      customerId: a.customerId, zoneId: a.zoneId, items: "1 te", address: "Avance 1", paymentMethod: "cash", fee: 1000,
    });

    const preparing = await service.advanceOrder(pool, a.employee.staff, order.id);
    const ready = await service.advanceOrder(pool, a.admin.staff, order.id);

    expect([preparing.state, ready.state]).toEqual(["in_preparation", "ready_for_pickup"]);
    expect((await events(a, order.id)).slice(1).map((e) => [e.from_state, e.to_state])).toEqual([
      ["received", "in_preparation"],
      ["in_preparation", "ready_for_pickup"],
    ]);
    expect(await rejection(service.advanceOrder(pool, a.admin.staff, order.id))).toBeInstanceOf(ValidationError);
  });
});

describe("cancellation", () => {
  test("without the confirmed flag nothing changes", async () => {
    const order = await readyOrder(a);
    const before = await snapshot(pool, a.businessId);

    expect(await rejection(service.cancelOrder(pool, a.admin.staff, order.id, false))).toBeInstanceOf(ValidationError);

    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("with confirmation cancels and writes one event; final orders cannot be cancelled", async () => {
    const order = await readyOrder(a);

    const cancelled = await service.cancelOrder(pool, a.employee.staff, order.id, true);

    expect(cancelled.state).toBe("cancelled");
    expect((await events(a, order.id)).at(-1)).toMatchObject({ from_state: "ready_for_pickup", to_state: "cancelled" });
    expect(await rejection(service.cancelOrder(pool, a.admin.staff, order.id, true))).toBeInstanceOf(ValidationError);
  });
});

describe("dispatch", () => {
  test("assigns a ready order to an active driver with one event and one notification", async () => {
    const order = await readyOrder(a);
    const { calls, notify } = recorder();

    const assigned = await service.dispatchOrder(pool, a.employee.staff, order.id, a.driverId, true, notify);

    expect(assigned).toMatchObject({ state: "assigned", driver_id: a.driverId });
    expect((await events(a, order.id)).filter((e) => e.to_state === "assigned")).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe(a.driver.telegramId);
  });

  test("without confirmation nothing changes and nobody is notified", async () => {
    const order = await readyOrder(a);
    const { calls, notify } = recorder();
    const before = await snapshot(pool, a.businessId);

    expect(await rejection(service.dispatchOrder(pool, a.admin.staff, order.id, a.driverId, false, notify))).toBeInstanceOf(
      ValidationError,
    );

    expect(await snapshot(pool, a.businessId)).toEqual(before);
    expect(calls).toHaveLength(0);
  });

  test("an inactive driver is rejected with no change and no notification", async () => {
    const order = await readyOrder(a);
    await service.setDriverActive(pool, a.admin.staff, a.otherDriverId, false);
    const { calls, notify } = recorder();
    const before = await snapshot(pool, a.businessId);

    expect(await rejection(service.dispatchOrder(pool, a.admin.staff, order.id, a.otherDriverId, true, notify))).toBeInstanceOf(
      ValidationError,
    );

    expect(await snapshot(pool, a.businessId)).toEqual(before);
    expect(calls).toHaveLength(0);
    await service.setDriverActive(pool, a.admin.staff, a.otherDriverId, true);
  });

  test("a driver of another business is rejected with no change and no notification", async () => {
    const order = await readyOrder(a);
    const { calls, notify } = recorder();
    const before = await snapshot(pool, a.businessId);

    expect(await rejection(service.dispatchOrder(pool, a.admin.staff, order.id, b.driverId, true, notify))).toBeInstanceOf(
      NotFoundError,
    );

    expect(await snapshot(pool, a.businessId)).toEqual(before);
    expect(calls).toHaveLength(0);
  });

  test("reassigning an assigned order switches the driver and notifies the new one", async () => {
    const order = await readyOrder(a);
    await service.dispatchOrder(pool, a.admin.staff, order.id, a.driverId, true, recorder().notify);
    const { calls, notify } = recorder();

    const reassigned = await service.dispatchOrder(pool, a.admin.staff, order.id, a.otherDriverId, true, notify);

    expect(reassigned).toMatchObject({ state: "assigned", driver_id: a.otherDriverId });
    expect(calls.map(([telegramId]) => telegramId)).toEqual([a.otherDriver.telegramId]);
    expect((await events(a, order.id)).at(-1)).toMatchObject({ from_state: "assigned", to_state: "assigned" });
  });

  test("listing shows active drivers with their on_the_way load", async () => {
    const order = await readyOrder(a);
    await service.dispatchOrder(pool, a.admin.staff, order.id, a.driverId, true, recorder().notify);
    await service.changeOrderState(pool, a.driver.staff, order.id, "on_the_way");
    await service.setDriverActive(pool, a.admin.staff, a.otherDriverId, false);

    const { orders, drivers } = await service.listDispatch(pool, a.employee.staff);

    expect(drivers.map((d) => [d.id, d.load])).toEqual([[a.driverId, 1]]);
    expect(orders.some((o) => o.id === order.id)).toBe(true);
    await service.setDriverActive(pool, a.admin.staff, a.otherDriverId, true);
  });
});

describe("tenant isolation", () => {
  test("another business cannot advance, cancel, dispatch or list these orders", async () => {
    const order = await readyOrder(a);
    const { calls, notify } = recorder();
    const before = await snapshot(pool, a.businessId);

    expect(await rejection(service.advanceOrder(pool, b.admin.staff, order.id))).toBeInstanceOf(NotFoundError);
    expect(await rejection(service.cancelOrder(pool, b.admin.staff, order.id, true))).toBeInstanceOf(NotFoundError);
    expect(await rejection(service.dispatchOrder(pool, b.admin.staff, order.id, b.driverId, true, notify))).toBeInstanceOf(
      NotFoundError,
    );
    const listing = await service.listDispatch(pool, b.admin.staff);

    expect(listing.orders.some((o) => o.id === order.id)).toBe(false);
    expect(await snapshot(pool, a.businessId)).toEqual(before);
    expect(calls).toHaveLength(0);
  });
});
