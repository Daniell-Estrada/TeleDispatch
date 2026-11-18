import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool, PoolClient } from "pg";
import * as repo from "../../src/domain/repositories";
import { resetDatabase, seedTenant, snapshot, testPool } from "./seed";

type Tenant = Awaited<ReturnType<typeof seedTenant>>;

let pool: Pool;
let client: PoolClient;
let a: Tenant;
let b: Tenant;

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
  a = await seedTenant(pool, "A");
  b = await seedTenant(pool, "B");
  // Superuser connection: RLS is bypassed, so only the explicit business_id filter protects B.
  client = await pool.connect();
});

afterAll(async () => {
  client.release();
  await pool.end();
});

/** Calls every repository function as tenant `me` aimed at the ids of tenant `other`. */
async function attack(me: Tenant, other: Tenant) {
  const biz = me.businessId;
  return {
    getBusinessIsOwn: (await repo.getBusiness(client, biz))?.id,
    listZones: await repo.listZones(client, biz),
    setZoneActive: await repo.setZoneActive(client, biz, other.zoneId, false),
    createRateRule: await repo.createRateRule(client, biz, other.zoneId, 1),
    listRateRules: await repo.listRateRules(client, biz),
    listMemberships: await repo.listMemberships(client, biz),
    createDriver: await repo.createDriver(client, biz, other.driver.staff.membershipId),
    getDriver: await repo.getDriver(client, biz, other.driverId),
    getDriverByMembership: await repo.getDriverByMembership(client, biz, other.driver.staff.membershipId),
    findCustomer: await repo.findCustomerByTelegram(client, biz, other.customerTelegramId),
    createOrderForeignCustomer: await repo.createOrder(client, biz, order(me.zoneId, other.customerId, me)),
    createOrderForeignZone: await repo.createOrder(client, biz, order(other.zoneId, me.customerId, me)),
    getOrder: await repo.getOrder(client, biz, other.orderId),
    listOrders: await repo.listOrders(client, biz),
    assignForeignOrder: await repo.assignDriver(client, biz, other.orderId, me.driverId),
    assignForeignDriver: await repo.assignDriver(client, biz, me.orderId, other.driverId),
    setOrderState: await repo.setOrderState(client, biz, other.orderId, "cancelled"),
    confirmOrder: await repo.confirmOrder(client, biz, other.orderId, other.customerId),
    insertOrderEvent: await repo.insertOrderEvent(client, biz, other.orderId, me.admin.staff.userId, null, "received"),
    listOrderEvents: await repo.listOrderEvents(client, biz, other.orderId),
  };
}

function order(zoneId: number, customerId: number, me: Tenant) {
  return {
    customerId, zoneId, items: "x", address: "y", paymentMethod: "cash", fee: 1,
    createdBy: me.admin.staff.userId,
  };
}

describe.each([
  ["A", "B"],
  ["B", "A"],
] as const)("repositories: tenant %s against tenant %s", (meName, otherName) => {
  const tenants = () => ({ A: a, B: b });

  test("no repository function reads or changes the other tenant's rows", async () => {
    const me = tenants()[meName];
    const other = tenants()[otherName];
    const before = await snapshot(pool, other.businessId);

    const r = await attack(me, other);

    expect(r.getBusinessIsOwn).toBe(me.businessId);
    for (const list of [r.listZones, r.listRateRules, r.listMemberships, r.listOrders]) {
      expect(list.length).toBeGreaterThan(0);
    }
    expect(r.listZones.every((z) => z.business_id === me.businessId)).toBe(true);
    expect(r.listRateRules.map((x) => x.id)).toEqual([me.rateRuleId]);
    expect(r.listMemberships.every((m) => m.business_id === me.businessId)).toBe(true);
    expect(r.listOrders.map((o) => o.id)).toEqual([me.orderId]);
    expect(r.listOrderEvents).toEqual([]);

    const mustBeNull = [
      "setZoneActive", "createRateRule", "createDriver", "getDriver", "getDriverByMembership",
      "findCustomer", "createOrderForeignCustomer", "createOrderForeignZone", "getOrder",
      "assignForeignOrder", "assignForeignDriver", "setOrderState", "confirmOrder", "insertOrderEvent",
    ] as const;
    for (const name of mustBeNull) expect([name, r[name]]).toEqual([name, null]);

    expect(await snapshot(pool, other.businessId)).toEqual(before);
  });
});
