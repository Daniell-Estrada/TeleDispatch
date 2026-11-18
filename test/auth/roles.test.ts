import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { resolveCustomerActor, resolveStaffActor } from "../../src/domain/auth";
import type { OrderState } from "../../src/domain/repositories";
import * as service from "../../src/domain/services";
import {
  AmbiguousMembershipError,
  NotAMemberError,
  NotFoundError,
  PermissionDeniedError,
  type Actor,
} from "../../src/shared/auth";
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

async function denied(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(PermissionDeniedError);
}

describe("resolving a Telegram user", () => {
  test("maps to exactly one membership with role and business", async () => {
    const actor = await resolveStaffActor(pool, a.driver.telegramId);
    expect(actor).toEqual(a.driver.staff);
  });

  test("unknown user is rejected", async () => {
    const error = await resolveStaffActor(pool, 999_999_999).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(NotAMemberError);
  });

  test("a user in two businesses is rejected as ambiguous", async () => {
    await pool.query("INSERT INTO memberships (business_id, user_id, role) VALUES ($1, $2, 'employee')", [
      b.businessId,
      a.employee.staff.userId,
    ]);
    const error = await resolveStaffActor(pool, a.employee.telegramId).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(AmbiguousMembershipError);
    await pool.query("DELETE FROM memberships WHERE business_id = $1 AND user_id = $2", [
      b.businessId,
      a.employee.staff.userId,
    ]);
  });

  test("a customer resolves only inside their own business", async () => {
    expect(await resolveCustomerActor(pool, a.businessId, a.customerTelegramId)).toEqual(a.customer);
    expect(await resolveCustomerActor(pool, b.businessId, a.customerTelegramId)).toBeNull();
  });
});

describe("role matrix", () => {
  const configure = (actor: Actor) => service.createZone(pool, actor, `Zona ${Math.random()}`);
  const register = (actor: Actor) =>
    service.registerOrder(pool, actor, {
      customerId: a.customerId, zoneId: a.zoneId, items: "1 cafe", address: `Calle ${Math.random()}`,
      paymentMethod: "cash", fee: 1000,
    });
  const assign = (actor: Actor, orderId = a.orderId) => service.assignOrder(pool, actor, orderId, a.driverId);
  const changeState = (actor: Actor, orderId = a.orderId, state: OrderState = "on_the_way") =>
    service.changeOrderState(pool, actor, orderId, state);
  const readyOrder = async () => {
    const created = await register(a.admin.staff);
    await changeState(a.admin.staff, created.id, "in_preparation");
    await changeState(a.admin.staff, created.id, "ready_for_pickup");
    return created.id;
  };
  const confirm = (actor: Actor) => service.confirmOrder(pool, actor, a.orderId);

  test("admin can configure, register, assign and change state", async () => {
    await configure(a.admin.staff);
    await register(a.admin.staff);
    const orderId = await readyOrder();
    await assign(a.admin.staff, orderId);
    await changeState(a.admin.staff, orderId);
  });

  test("employee can register and assign but not configure or change state", async () => {
    await register(a.employee.staff);
    const orderId = await readyOrder();
    await assign(a.employee.staff, orderId);
    await denied(configure(a.employee.staff));
    await denied(changeState(a.employee.staff, orderId));
  });

  test("driver cannot configure, register, assign or confirm", async () => {
    await denied(configure(a.driver.staff));
    await denied(register(a.driver.staff));
    await denied(assign(a.driver.staff));
    await denied(confirm(a.driver.staff));
  });

  test("customer can only confirm and read", async () => {
    await denied(configure(a.customer));
    await denied(register(a.customer));
    await denied(assign(a.customer));
    await denied(changeState(a.customer));
    await service.confirmOrder(pool, a.customer, a.orderId);
  });

  test("a driver assigning gets permission denied and nothing changes in the database", async () => {
    const before = await snapshot(pool, a.businessId);
    await denied(service.assignOrder(pool, a.driver.staff, a.orderId, a.otherDriverId));
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("driver changes only orders assigned to them", async () => {
    const orderId = await readyOrder();
    await service.assignOrder(pool, a.admin.staff, orderId, a.driverId);
    const before = await snapshot(pool, a.businessId);
    await denied(service.changeOrderState(pool, a.otherDriver.staff, orderId, "on_the_way"));
    expect(await snapshot(pool, a.businessId)).toEqual(before);
    await service.changeOrderState(pool, a.driver.staff, orderId, "on_the_way");
    const updated = await service.changeOrderState(pool, a.driver.staff, orderId, "delivered");
    expect(updated.state).toBe("delivered");
  });

  test("customer confirms and reads only their own orders", async () => {
    const own = await service.listOrders(pool, a.customer);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((o) => o.customer_id === a.customerId)).toBe(true);
    expect(await service.listOrders(pool, a.otherCustomer)).toEqual([]);

    const notOwn = await service.getOrder(pool, a.otherCustomer, a.orderId).then(() => null, (e: unknown) => e);
    expect(notOwn).toBeInstanceOf(NotFoundError);
    const cannotConfirm = await service.confirmOrder(pool, a.otherCustomer, a.orderId).then(() => null, (e: unknown) => e);
    expect(cannotConfirm).toBeInstanceOf(NotFoundError);
  });

  test("a driver reads only orders assigned to them", async () => {
    expect((await service.listOrders(pool, a.driver.staff)).every((o) => o.driver_id === a.driverId)).toBe(true);
    expect(await service.listOrders(pool, a.otherDriver.staff)).toEqual([]);
  });

  test("an actor of business A cannot act on business B's order through any service", async () => {
    const before = await snapshot(pool, b.businessId);
    for (const call of [
      () => service.getOrder(pool, a.admin.staff, b.orderId),
      () => service.assignOrder(pool, a.admin.staff, b.orderId, a.driverId),
      () => service.changeOrderState(pool, a.admin.staff, b.orderId, "cancelled"),
      () => service.confirmOrder(pool, a.customer, b.orderId),
    ]) {
      expect(await call().then(() => null, (e: unknown) => e)).toBeInstanceOf(NotFoundError);
    }
    expect(await snapshot(pool, b.businessId)).toEqual(before);
  });
});
