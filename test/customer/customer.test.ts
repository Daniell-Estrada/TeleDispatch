import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { withBusiness } from "../../src/db/tenant";
import * as repo from "../../src/domain/repositories";
import * as service from "../../src/domain/services";
import { NotFoundError, ValidationError } from "../../src/shared/auth";
import { resetDatabase, seedTenant, snapshot, testPool } from "../auth/seed";
import { AmbiguousMembershipError } from "../../src/shared/auth";
import { resolveCustomerActor } from "../../src/domain/auth";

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

function events(tenant: Tenant, orderId: number) {
  return withBusiness(pool, tenant.businessId, (tx) => repo.listOrderEvents(tx, tenant.businessId, orderId));
}

function confirmationEvents(tenant: Tenant, orderId: number) {
  return events(tenant, orderId).then((list) => list.filter((event) => event.to_state === null && event.from_state === null));
}

async function newOrder(tenant: Tenant, notes?: string) {
  sequence += 1;
  return service.submitOrder(pool, tenant.admin.staff, {
    customerName: "Carla",
    customerPhone: `300${tenant.businessId}${sequence}`,
    items: "1 cafe",
    address: `Entrega ${sequence}`,
    zoneId: tenant.zoneId,
    notes,
    paymentMethod: "cash",
  });
}

describe("customer confirmation and status", () => {
  test("status is unavailable while the business flag is off", async () => {
    const status = await service.getOrderStatus(pool, a.customer, a.orderId);
    expect(status).toEqual({ available: false });
  });

  test("a wrong or malformed code is rejected without linking anything", async () => {
    const before = await snapshot(pool, a.businessId);
    await expect(service.linkCustomer(pool, 777_001, `${a.businessId}-00000000`)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.linkCustomer(pool, 777_001, "nonsense")).rejects.toBeInstanceOf(ValidationError);
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("a code links a new Telegram account to the customer of the order", async () => {
    const order = await newOrder(a);
    const code = await service.getConfirmationCode(pool, a.employee.staff, order.id);
    const linked = await service.linkCustomer(pool, 777_002, code);
    expect(linked.orderId).toBe(order.id);
    expect(linked.actor).toEqual({ kind: "customer", customerId: order.customer_id, businessId: a.businessId });
    const again = await service.linkCustomer(pool, 777_002, code.toUpperCase());
    expect(again.actor).toEqual(linked.actor);
  });

  test("a code already linked to another Telegram account is rejected", async () => {
    const order = await newOrder(a);
    const code = await service.getConfirmationCode(pool, a.admin.staff, order.id);
    await service.linkCustomer(pool, 777_003, code);
    await expect(service.linkCustomer(pool, 777_004, code)).rejects.toBeInstanceOf(ValidationError);
  });

  test("confirming sets confirmed_at and writes exactly one event without changing state", async () => {
    const order = await newOrder(a);
    const code = await service.getConfirmationCode(pool, a.admin.staff, order.id);
    const { actor } = await service.linkCustomer(pool, 777_005, code);
    const before = await events(a, order.id);
    const confirmed = await service.confirmOrder(pool, actor, order.id);
    expect(confirmed.confirmed_at).not.toBeNull();
    expect(confirmed.state).toBe(order.state);
    const after = await events(a, order.id);
    expect(after.length).toBe(before.length + 1);
    expect(await confirmationEvents(a, order.id)).toHaveLength(1);
    const stored = await withBusiness(pool, a.businessId, (tx) => repo.getOrder(tx, a.businessId, order.id));
    expect(stored!.state).toBe(order.state);
    expect(stored!.confirmed_at).not.toBeNull();
  });

  test("confirming twice does not write a second event", async () => {
    const order = await newOrder(a);
    const code = await service.getConfirmationCode(pool, a.admin.staff, order.id);
    const { actor } = await service.linkCustomer(pool, 777_006, code);
    const first = await service.confirmOrder(pool, actor, order.id);
    const second = await service.confirmOrder(pool, actor, order.id);
    expect(second.confirmed_at).toEqual(first.confirmed_at);
    expect(await confirmationEvents(a, order.id)).toHaveLength(1);
  });

  test("a customer cannot confirm or read another customer's order", async () => {
    const before = await snapshot(pool, a.businessId);
    await expect(service.confirmOrder(pool, a.otherCustomer, a.orderId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.getOrder(pool, a.otherCustomer, a.orderId)).rejects.toBeInstanceOf(NotFoundError);
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("with the flag on, status returns the current state of the customer's own order", async () => {
    await service.updateBusiness(pool, a.admin.staff, { customerStatusEnabled: true });
    const order = await newOrder(a);
    const code = await service.getConfirmationCode(pool, a.admin.staff, order.id);
    const { actor } = await service.linkCustomer(pool, 777_007, code);
    await service.confirmOrder(pool, actor, order.id);
    await service.advanceOrder(pool, a.employee.staff, order.id);
    const status = await service.getOrderStatus(pool, actor, order.id);
    expect(status).toMatchObject({ available: true, orderId: order.id, state: "in_preparation" });
    await expect(service.getOrderStatus(pool, a.otherCustomer, order.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  test("internal notes are not exposed to the customer", async () => {
    const order = await newOrder(a, "nota interna");
    const code = await service.getConfirmationCode(pool, a.admin.staff, order.id);
    const { actor } = await service.linkCustomer(pool, 777_008, code);
    const status = await service.getOrderStatus(pool, actor, order.id);
    expect(Object.keys(status).sort()).toEqual(["available", "confirmedAt", "orderId", "state"]);
    expect((await service.getOrder(pool, actor, order.id)).notes).toBeNull();
    expect((await service.getOrder(pool, a.admin.staff, order.id)).notes).toBe("nota interna");
  });

  test("another business cannot use or read this business's order or code", async () => {
    const order = await newOrder(a);
    const code = await service.getConfirmationCode(pool, a.admin.staff, order.id);
    const suffix = code.split("-")[1];
    await expect(service.linkCustomer(pool, 777_009, `${b.businessId}-${suffix}`)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.getOrderStatus(pool, b.customer, order.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.confirmOrder(pool, b.customer, order.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.getConfirmationCode(pool, b.admin.staff, order.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  test("business B customer redeeming business A's code is rejected", async () => {
    const order = await newOrder(a);
    const code = await service.getConfirmationCode(pool, a.admin.staff, order.id);
    const before = await snapshot(pool, a.businessId);
    await expect(service.linkCustomer(pool, b.customerTelegramId, code)).rejects.toBeInstanceOf(ValidationError);
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("business A's own customer can still redeem and confirm", async () => {
    const { rows } = await pool.query<{ id: number }>(
      `INSERT INTO orders (business_id, customer_id, zone_id, items, address, payment_method, fee, created_by)
       VALUES ($1, $2, $3, '2 pizzas', 'Calle 5 bis', 'cash', 3000, $4) RETURNING id`,
      [a.businessId, a.customerId, a.zoneId, a.admin.staff.userId],
    );
    const orderId = rows[0]!.id;
    const code = await service.getConfirmationCode(pool, a.admin.staff, orderId);
    const { actor } = await service.linkCustomer(pool, a.customerTelegramId, code);
    expect(actor).toEqual({ kind: "customer", customerId: a.customerId, businessId: a.businessId });
    const confirmed = await service.confirmOrder(pool, actor, orderId);
    expect(confirmed.confirmed_at).not.toBeNull();
  });

  test("telegram id present in two businesses is rejected at resolution", async () => {
    await pool.query("UPDATE customers SET telegram_id = $1 WHERE id = $2", [a.customerTelegramId, b.otherCustomerId]);
    await expect(resolveCustomerActor(pool, a.businessId, a.customerTelegramId)).rejects.toBeInstanceOf(AmbiguousMembershipError);
  });

  test("no regressions - existing linkCustomer scenarios still pass", async () => {
    const order = await newOrder(a);
    const code = await service.getConfirmationCode(pool, a.admin.staff, order.id);
    const linked = await service.linkCustomer(pool, 777_010, code);
    expect(linked.orderId).toBe(order.id);
    expect(linked.actor).toEqual({ kind: "customer", customerId: order.customer_id, businessId: a.businessId });
    const again = await service.linkCustomer(pool, 777_010, code.toUpperCase());
    expect(again.actor).toEqual(linked.actor);
  });
});