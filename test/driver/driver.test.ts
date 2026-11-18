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

async function assignedOrder(tenant: Tenant, driverId: number) {
  sequence += 1;
  const order = await service.registerOrder(pool, tenant.admin.staff, {
    customerId: tenant.customerId, zoneId: tenant.zoneId, items: "1 cafe", address: `Entrega ${sequence}`,
    paymentMethod: "cash", fee: 1000,
  });
  await service.advanceOrder(pool, tenant.employee.staff, order.id);
  await service.advanceOrder(pool, tenant.employee.staff, order.id);
  await service.assignOrder(pool, tenant.admin.staff, order.id, driverId);
  return order;
}

function events(tenant: Tenant, orderId: number) {
  return withBusiness(pool, tenant.businessId, (tx) => repo.listOrderEvents(tx, tenant.businessId, orderId));
}

async function rejection(promise: Promise<unknown>) {
  return promise.then(() => null, (error: unknown) => error);
}

describe("driver orders", () => {
  test("a driver lists only their own orders", async () => {
    const own = await assignedOrder(a, a.driverId);
    const other = await assignedOrder(a, a.otherDriverId);

    const listed = (await service.listOrders(pool, a.driver.staff)).map((order) => order.id);

    expect(listed).toContain(own.id);
    expect(listed).not.toContain(other.id);
  });

  test("marking on the way then delivered writes two events", async () => {
    const order = await assignedOrder(a, a.driverId);
    const before = (await events(a, order.id)).length;

    await service.updateDeliveryState(pool, a.driver.staff, order.id, "on_the_way");
    const delivered = await service.updateDeliveryState(pool, a.driver.staff, order.id, "delivered");

    expect(delivered.state).toBe("delivered");
    expect((await events(a, order.id)).slice(before).map((e) => [e.from_state, e.to_state])).toEqual([
      ["assigned", "on_the_way"],
      ["on_the_way", "delivered"],
    ]);
  });

  test("requesting another driver's order is not found and changes nothing", async () => {
    const order = await assignedOrder(a, a.otherDriverId);
    const before = await snapshot(pool, a.businessId);

    expect(await rejection(service.updateDeliveryState(pool, a.driver.staff, order.id, "on_the_way"))).toBeInstanceOf(
      NotFoundError,
    );
    expect(await rejection(service.reportNovelty(pool, a.driver.staff, order.id, "Cliente ausente"))).toBeInstanceOf(
      NotFoundError,
    );
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("a novelty is stored as a note event without changing the state", async () => {
    const order = await assignedOrder(a, a.driverId);

    await service.reportNovelty(pool, a.driver.staff, order.id, "Cliente no contesta");

    const last = (await events(a, order.id)).at(-1)!;
    expect([last.from_state, last.to_state, last.note, last.actor_user_id]).toEqual([
      null, null, "Cliente no contesta", a.driver.staff.userId,
    ]);
    expect((await service.getOrder(pool, a.driver.staff, order.id)).state).toBe("assigned");
  });

  test("an invalid transition is rejected and writes no event", async () => {
    const order = await assignedOrder(a, a.driverId);
    const before = (await events(a, order.id)).length;

    expect(await rejection(service.updateDeliveryState(pool, a.driver.staff, order.id, "delivered"))).toBeInstanceOf(
      ValidationError,
    );
    expect((await events(a, order.id)).length).toBe(before);
  });

  test("a driver of another business gets not found", async () => {
    const order = await assignedOrder(a, a.driverId);
    const before = await snapshot(pool, a.businessId);

    expect(await rejection(service.updateDeliveryState(pool, b.driver.staff, order.id, "on_the_way"))).toBeInstanceOf(
      NotFoundError,
    );
    expect(await rejection(service.reportNovelty(pool, b.driver.staff, order.id, "x"))).toBeInstanceOf(NotFoundError);
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });
});
