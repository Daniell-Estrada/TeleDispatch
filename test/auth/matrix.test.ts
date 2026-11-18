import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import * as service from "../../src/domain/services";
import { PermissionDeniedError, type Action, type Actor } from "../../src/shared/auth";
import { resetDatabase, seedTenant, testPool } from "./seed";

type Tenant = Awaited<ReturnType<typeof seedTenant>>;

let pool: Pool;
let a: Tenant;
let sequence = 0;

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
  a = await seedTenant(pool, "A");
});

afterAll(async () => {
  await pool.end();
});

async function freshOrder(): Promise<number> {
  sequence += 1;
  const order = await service.registerOrder(pool, a.admin.staff, {
    customerId: a.customerId, zoneId: a.zoneId, items: "1 cafe", address: `Matriz ${sequence}`,
    paymentMethod: "cash", fee: 1000,
  });
  await service.advanceOrder(pool, a.admin.staff, order.id);
  await service.advanceOrder(pool, a.admin.staff, order.id);
  return order.id;
}

async function assignedOrder(): Promise<number> {
  const orderId = await freshOrder();
  await service.assignOrder(pool, a.admin.staff, orderId, a.driverId);
  return orderId;
}

const calls: Record<Action, (actor: Actor) => Promise<unknown>> = {
  configure: (actor) => service.createZone(pool, actor, `Matriz zona ${++sequence}`),
  register_order: (actor) =>
    service.registerOrder(pool, actor, {
      customerId: a.customerId, zoneId: a.zoneId, items: "1 te", address: `Registro ${++sequence}`,
      paymentMethod: "cash", fee: 1000,
    }),
  assign_order: async (actor) => service.assignOrder(pool, actor, await freshOrder(), a.driverId),
  change_order_state: async (actor) => service.changeOrderState(pool, actor, await assignedOrder(), "on_the_way"),
  confirm_order: (actor) => service.confirmOrder(pool, actor, a.orderId),
  read_orders: (actor) => service.listOrders(pool, actor),
};

const expectedAllowed: Record<string, Action[]> = {
  admin: ["configure", "register_order", "assign_order", "change_order_state", "read_orders"],
  employee: ["register_order", "assign_order", "read_orders"],
  driver: ["change_order_state", "read_orders"],
  customer: ["confirm_order", "read_orders"],
};

const actors = (): Record<string, Actor> => ({
  admin: a.admin.staff,
  employee: a.employee.staff,
  driver: a.driver.staff,
  customer: a.customer,
});

describe("role matrix across every action", () => {
  for (const role of Object.keys(expectedAllowed)) {
    for (const action of Object.keys(calls) as Action[]) {
      const allowed = expectedAllowed[role]!.includes(action);
      test(`${role} ${allowed ? "can" : "cannot"} ${action}`, async () => {
        const actor = actors()[role]!;
        if (allowed) {
          await calls[action](actor);
          return;
        }
        const error = await calls[action](actor).then(() => null, (e: unknown) => e);
        expect(error).toBeInstanceOf(PermissionDeniedError);
      });
    }
  }
});
