import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import * as service from "../../src/domain/services";
import { NotFoundError, PermissionDeniedError, ValidationError } from "../../src/shared/auth";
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

function form(tenant: Tenant, overrides: Partial<Parameters<typeof service.submitOrder>[2]> = {}) {
  sequence += 1;
  return {
    customerName: "Carla",
    customerPhone: `300${sequence}`,
    items: "2 empanadas",
    address: `Carrera ${sequence}`,
    zoneId: tenant.zoneId,
    paymentMethod: "efectivo",
    ...overrides,
  };
}

async function rejection(promise: Promise<unknown>) {
  return promise.then(() => null, (error: unknown) => error);
}

describe("order registration", () => {
  test("a confirmed form stores one received order with the zone fee", async () => {
    const before = await service.listOrders(pool, a.employee.staff);

    const order = await service.submitOrder(pool, a.employee.staff, form(a, { notes: "sin cebolla" }));

    const after = await service.listOrders(pool, a.employee.staff);
    expect(after).toHaveLength(before.length + 1);
    expect(order).toMatchObject({
      state: "received", fee: "3000.00", zone_id: a.zoneId, business_id: a.businessId,
      created_by: a.employee.staff.userId, notes: "sin cebolla",
    });
  });

  test("the same phone reuses the customer", async () => {
    const first = form(a);
    const one = await service.submitOrder(pool, a.employee.staff, first);
    const two = await service.submitOrder(pool, a.employee.staff, { ...first, address: "Otra dirección" });

    expect(two.customer_id).toBe(one.customer_id);
  });

  test("a deactivated zone returns no coverage and writes nothing", async () => {
    await service.setZoneActive(pool, a.admin.staff, a.zoneId, false);
    try {
      const before = await snapshot(pool, a.businessId);

      const error = await rejection(service.submitOrder(pool, a.employee.staff, form(a)));

      expect(error).toBeInstanceOf(ValidationError);
      expect(await service.getZoneFee(pool, a.employee.staff, a.zoneId)).toEqual({ covered: false });
      expect(await service.listActiveZones(pool, a.employee.staff)).toHaveLength(0);
      expect(await snapshot(pool, a.businessId)).toEqual(before);
    } finally {
      await service.setZoneActive(pool, a.admin.staff, a.zoneId, true);
    }
  });

  test("a duplicate order returns a message and writes no second row", async () => {
    const input = form(a);
    await service.submitOrder(pool, a.employee.staff, input);
    const before = await snapshot(pool, a.businessId);

    const error = await rejection(service.submitOrder(pool, a.employee.staff, input));

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toContain("Ya existe un pedido");
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("a driver cannot register orders", async () => {
    const before = await snapshot(pool, a.businessId);

    const error = await rejection(service.submitOrder(pool, a.driver.staff, form(a)));

    expect(error).toBeInstanceOf(PermissionDeniedError);
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("a zone of another business is not found and nothing is written", async () => {
    const beforeA = await snapshot(pool, a.businessId);
    const beforeB = await snapshot(pool, b.businessId);

    const error = await rejection(service.submitOrder(pool, a.employee.staff, form(a, { zoneId: b.zoneId })));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(await snapshot(pool, a.businessId)).toEqual(beforeA);
    expect(await snapshot(pool, b.businessId)).toEqual(beforeB);
  });

  test("an order registered in one business is invisible to the other", async () => {
    const order = await service.submitOrder(pool, a.employee.staff, form(a));

    const seenByB = await service.listOrders(pool, b.employee.staff);

    expect(seenByB.map((row) => row.id)).not.toContain(order.id);
    expect(await rejection(service.getOrder(pool, b.employee.staff, order.id))).toBeInstanceOf(NotFoundError);
  });
});
