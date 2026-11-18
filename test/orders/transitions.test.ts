import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { withBusiness } from "../../src/db/tenant";
import type { OrderState } from "../../src/domain/repositories";
import * as repo from "../../src/domain/repositories";
import * as service from "../../src/domain/services";
import { NotFoundError, ValidationError } from "../../src/shared/auth";
import { resetDatabase, seedTenant, snapshot, testPool } from "../auth/seed";

type Tenant = Awaited<ReturnType<typeof seedTenant>>;

const STATES: OrderState[] = [
  "received", "in_preparation", "ready_for_pickup", "assigned", "on_the_way", "delivered", "cancelled",
];

const FORWARD: Array<[OrderState, OrderState]> = [
  ["received", "in_preparation"],
  ["in_preparation", "ready_for_pickup"],
  ["ready_for_pickup", "assigned"],
  ["assigned", "on_the_way"],
  ["on_the_way", "delivered"],
];

const CANCELLABLE: OrderState[] = ["received", "in_preparation", "ready_for_pickup", "assigned", "on_the_way"];

const VALID: Array<[OrderState, OrderState]> = [
  ...FORWARD,
  ...CANCELLABLE.map((from): [OrderState, OrderState] => [from, "cancelled"]),
];

const INVALID = STATES.flatMap((from) =>
  STATES.filter((to) => !VALID.some(([f, t]) => f === from && t === to)).map((to): [OrderState, OrderState] => [from, to]),
);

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

async function newOrder(tenant: Tenant) {
  sequence += 1;
  return service.registerOrder(pool, tenant.admin.staff, {
    customerId: tenant.customerId, zoneId: tenant.zoneId, items: "1 cafe", address: `Pedido ${sequence}`,
    paymentMethod: "cash", fee: 1000,
  });
}

function move(tenant: Tenant, orderId: number, state: OrderState) {
  return state === "assigned"
    ? service.assignOrder(pool, tenant.admin.staff, orderId, tenant.driverId)
    : service.changeOrderState(pool, tenant.admin.staff, orderId, state);
}

async function reach(tenant: Tenant, orderId: number, state: OrderState) {
  if (state === "cancelled") {
    await move(tenant, orderId, "cancelled");
    return;
  }
  for (const [, step] of FORWARD) {
    if (state === "received") return;
    await move(tenant, orderId, step);
    if (step === state) return;
  }
}

function events(tenant: Tenant, orderId: number) {
  return withBusiness(pool, tenant.businessId, (tx) => repo.listOrderEvents(tx, tenant.businessId, orderId));
}

async function stateOf(tenant: Tenant, orderId: number) {
  return (await service.getOrder(pool, tenant.admin.staff, orderId)).state;
}

async function rejection(promise: Promise<unknown>) {
  return promise.then(() => null, (error: unknown) => error);
}

describe("order state machine", () => {
  test("walks an order from received to delivered writing five transition events", async () => {
    const order = await newOrder(a);
    for (const [, step] of FORWARD) await move(a, order.id, step);

    const log = await events(a, order.id);
    expect(await stateOf(a, order.id)).toBe("delivered");
    expect(log.filter((event) => event.from_state !== null).map((e) => [e.from_state, e.to_state])).toEqual(FORWARD);
    expect(log).toHaveLength(6);
  });

  test.each(VALID)("transition %s -> %s succeeds and writes exactly one event", async (from, to) => {
    const order = await newOrder(a);
    await reach(a, order.id, from);
    const before = await events(a, order.id);

    await move(a, order.id, to);

    const after = await events(a, order.id);
    expect(await stateOf(a, order.id)).toBe(to);
    expect(after).toHaveLength(before.length + 1);
    expect(after.at(-1)).toMatchObject({
      order_id: order.id, business_id: a.businessId, actor_user_id: a.admin.staff.userId,
      from_state: from, to_state: to,
    });
  });

  test.each(INVALID)("transition %s -> %s is rejected with no state change and no event", async (from, to) => {
    const order = await newOrder(a);
    await reach(a, order.id, from);
    const before = await snapshot(pool, a.businessId);

    expect(await rejection(move(a, order.id, to))).toBeInstanceOf(ValidationError);

    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("changing state to assigned without the assignment flow is rejected", async () => {
    const order = await newOrder(a);
    await reach(a, order.id, "ready_for_pickup");
    const before = await snapshot(pool, a.businessId);

    const error = await rejection(service.changeOrderState(pool, a.admin.staff, order.id, "assigned"));

    expect(error).toBeInstanceOf(ValidationError);
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("an order of another business cannot change state or be assigned", async () => {
    const foreign = await newOrder(b);
    await reach(b, foreign.id, "ready_for_pickup");
    const before = await snapshot(pool, b.businessId);

    expect(await rejection(service.changeOrderState(pool, a.admin.staff, foreign.id, "cancelled"))).toBeInstanceOf(
      NotFoundError,
    );
    expect(await rejection(service.assignOrder(pool, a.admin.staff, foreign.id, a.driverId))).toBeInstanceOf(
      NotFoundError,
    );
    expect(await snapshot(pool, b.businessId)).toEqual(before);
  });
});
