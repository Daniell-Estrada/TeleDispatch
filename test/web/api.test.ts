import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Api } from "grammy";
import type { Pool } from "pg";
import * as service from "../../src/domain/services";
import { codeAttempts } from "../../src/shared/attempts";
import { createWebServer } from "../../src/web/server";
import { resetDatabase, seedTenant, snapshot, testPool } from "../auth/seed";
import { signInitData } from "../helpers/init-data";

const TOKEN = "123456:web-test";

let pool: Pool;
let server: ReturnType<typeof createWebServer>;
let n = 0;
const sent: { chatId: number; text: string }[] = [];

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
  const api = {
    sendMessage: async (chatId: number, text: string) => {
      sent.push({ chatId, text });
      return { message_id: sent.length };
    },
  } as unknown as Api;
  server = createWebServer({ pool, api, attempts: codeAttempts(), botUsername: "t_bot", botToken: TOKEN }, 0);
});
afterAll(async () => {
  await server.stop(true);
  await pool.end();
});

const tenant = () => seedTenant(pool, `Web ${++n}`);

async function call(telegramId: number, path: string, body: unknown = {}, requestId?: string) {
  const initData = signInitData(
    { user: JSON.stringify({ id: telegramId, first_name: "Ana" }), auth_date: String(Math.floor(Date.now() / 1000)) },
    TOKEN,
  );
  const response = await fetch(`http://127.0.0.1:${server.port}${path}`, {
    method: "POST",
    headers: { authorization: `tma ${initData}`, ...(requestId ? { "x-request-id": requestId } : {}) },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as any };
}

describe("session", () => {
  test("a request without a valid Telegram signature is rejected with 401", async () => {
    const response = await fetch(`http://127.0.0.1:${server.port}/api/me`, { method: "POST", headers: { authorization: "tma hash=00" } });
    expect(response.status).toBe(401);
  });

  test("/api/me returns the staff role, or no role for someone outside every business", async () => {
    const a = await tenant();
    expect((await call(a.admin.telegramId, "/api/me")).body).toEqual({ id: a.admin.telegramId, name: "Ana", bot: "t_bot", role: "admin" });
    expect((await call(a.driver.telegramId, "/api/me")).body.role).toBe("driver");
    expect((await call(9_700_001, "/api/me")).body.role).toBeNull();
  });

  test("a new user registers a business and becomes its admin", async () => {
    const created = await call(9_700_002, "/api/business/create", { name: "Panadería", address: "Calle 3", contact: "300" });
    expect(created.status).toBe(200);
    expect((await call(9_700_002, "/api/me")).body.role).toBe("admin");
    expect((await call(9_700_002, "/api/business/create", { name: "Otra", address: "x", contact: "y" })).status).toBe(409);
  });
});

describe("admin panel", () => {
  test("the admin edits the business, including hours and status notices", async () => {
    const a = await tenant();
    const updated = await call(a.admin.telegramId, "/api/business/update", {
      phone: "3110000000",
      hours: "lun-vie 08:00-18:00",
      customerStatusEnabled: true,
    });
    expect(updated.body).toMatchObject({ phone: "3110000000", hours: "lun-vie 08:00-18:00", customerStatusEnabled: true });
    expect((await call(a.admin.telegramId, "/api/business/update", { hours: "cuando sea" })).status).toBe(400);
  });

  test("the admin manages zones and fees; an employee cannot", async () => {
    const a = await tenant();
    const zones = await call(a.admin.telegramId, "/api/zones/create", { name: "Norte", fee: 4500 });
    const norte = zones.body.find((zone: { name: string }) => zone.name === "Norte");
    expect(norte).toMatchObject({ fee: 4500, active: true });
    const off = await call(a.admin.telegramId, "/api/zones/active", { zoneId: norte.id, active: false });
    expect(off.body.find((zone: { id: number }) => zone.id === norte.id).active).toBe(false);
    expect((await call(a.admin.telegramId, "/api/zones/create", { name: "Norte" })).status).toBe(400);
    expect((await call(a.employee.telegramId, "/api/zones")).status).toBe(403);
  });

  test("the admin links a driver and deactivates it", async () => {
    const a = await tenant();
    const drivers = await call(a.admin.telegramId, "/api/staff/add", { telegramId: 9_700_100 + n, role: "driver" });
    const linked = drivers.body.find((driver: { telegram_id: string | number }) => Number(driver.telegram_id) === 9_700_100 + n);
    expect(linked.active).toBe(true);
    const after = await call(a.admin.telegramId, "/api/staff/driver-active", { driverId: linked.id, active: false });
    expect(after.body.find((driver: { id: number }) => driver.id === linked.id).active).toBe(false);
  });

  test("only the admin reads reports, and filters narrow the rows", async () => {
    const a = await tenant();
    const all = await call(a.admin.telegramId, "/api/reports");
    expect(all.body.orders.length).toBe(1);
    expect((await call(a.admin.telegramId, "/api/reports", { state: "delivered" })).body.orders).toHaveLength(0);
    expect((await call(a.employee.telegramId, "/api/reports")).status).toBe(403);
    expect((await call(a.driver.telegramId, "/api/reports")).status).toBe(403);
  });
});

describe("orders and dispatch", () => {
  test("an employee registers an order and gets the customer code; an uncovered zone writes nothing", async () => {
    const a = await tenant();
    const form = { customerName: "Luis", customerPhone: "3209998888", items: "2 arepas", address: "Cra 7", zoneId: a.zoneId, paymentMethod: "Efectivo" };
    const created = await call(a.employee.telegramId, "/api/orders/create", form);
    expect(created.body.order.state).toBe("received");
    expect(Number(created.body.order.fee)).toBe(3000);
    expect(created.body.code).toMatch(new RegExp(`^${a.businessId}-[0-9a-f]{8}$`));

    await service.setZoneActive(pool, a.admin.staff, a.zoneId, false);
    const before = await snapshot(pool, a.businessId);
    expect((await call(a.employee.telegramId, "/api/orders/create", { ...form, address: "Cra 8" })).status).toBe(400);
    expect(await snapshot(pool, a.businessId)).toEqual(before);
  });

  test("dispatch advances, assigns only with confirmation and notifies the driver", async () => {
    const a = await tenant();
    await call(a.employee.telegramId, "/api/dispatch/advance", { orderId: a.orderId });
    const ready = await call(a.employee.telegramId, "/api/dispatch/advance", { orderId: a.orderId });
    expect(ready.body.orders.find((order: { id: number }) => order.id === a.orderId).state).toBe("ready_for_pickup");

    const unconfirmed = await call(a.employee.telegramId, "/api/dispatch/assign", { orderId: a.orderId, driverId: a.driverId, confirmed: false });
    expect(unconfirmed.status).toBe(400);
    expect(sent.some((message) => message.chatId === a.driver.telegramId)).toBe(false);

    const assigned = await call(a.employee.telegramId, "/api/dispatch/assign", { orderId: a.orderId, driverId: a.driverId, confirmed: true });
    expect(assigned.body.notified).toBe(true);
    expect(sent.some((message) => message.chatId === a.driver.telegramId && message.text.includes("2 pizzas"))).toBe(true);
  });

  test("a replayed request with the same id is answered once and does not advance twice", async () => {
    const a = await tenant();
    const first = await call(a.employee.telegramId, "/api/dispatch/advance", { orderId: a.orderId }, "replay-1");
    const replay = await call(a.employee.telegramId, "/api/dispatch/advance", { orderId: a.orderId }, "replay-1");
    expect(replay.body).toEqual(first.body);
    const order = await service.getOrder(pool, a.admin.staff, a.orderId);
    expect(order.state).toBe("in_preparation");
    const next = await call(a.employee.telegramId, "/api/dispatch/advance", { orderId: a.orderId }, "replay-2");
    expect(next.body.orders.find((o: { id: number }) => o.id === a.orderId).state).toBe("ready_for_pickup");
  });

  test("cancelling needs confirmation; a driver cannot use dispatch", async () => {
    const a = await tenant();
    expect((await call(a.admin.telegramId, "/api/dispatch/cancel", { orderId: a.orderId, confirmed: false })).status).toBe(400);
    const cancelled = await call(a.admin.telegramId, "/api/dispatch/cancel", { orderId: a.orderId, confirmed: true });
    expect(cancelled.body.orders.some((order: { id: number }) => order.id === a.orderId)).toBe(false);
    expect((await call(a.driver.telegramId, "/api/dispatch")).status).toBe(403);
  });
});

describe("driver deliveries", () => {
  test("the driver sees only their orders, moves them to delivered and reports a novelty", async () => {
    const a = await tenant();
    await service.advanceOrder(pool, a.admin.staff, a.orderId);
    await service.advanceOrder(pool, a.admin.staff, a.orderId);
    await service.assignOrder(pool, a.admin.staff, a.orderId, a.driverId);

    expect((await call(a.otherDriver.telegramId, "/api/deliveries")).body).toHaveLength(0);
    expect((await call(a.otherDriver.telegramId, "/api/deliveries/state", { orderId: a.orderId, state: "on_the_way" })).status).toBe(404);

    const mine = await call(a.driver.telegramId, "/api/deliveries");
    expect(mine.body.map((order: { id: number }) => order.id)).toEqual([a.orderId]);
    await call(a.driver.telegramId, "/api/deliveries/note", { orderId: a.orderId, note: "Portería cerrada" });
    const onTheWay = await call(a.driver.telegramId, "/api/deliveries/state", { orderId: a.orderId, state: "on_the_way" });
    expect(onTheWay.body[0].state).toBe("on_the_way");
    const done = await call(a.driver.telegramId, "/api/deliveries/state", { orderId: a.orderId, state: "delivered" });
    expect(done.body).toHaveLength(0);
  });
});

describe("customer", () => {
  test("the customer opens the order with its code, confirms it, and sees the state only when enabled", async () => {
    const a = await tenant();
    const code = await service.getConfirmationCode(pool, a.admin.staff, a.orderId);
    const guest = a.customerTelegramId;

    const order = await call(guest, "/api/customer/order", { code });
    expect(order.body).toMatchObject({ id: a.orderId, confirmed: false });
    expect((await call(guest, "/api/customer/confirm", { code })).body.confirmed).toBe(true);
    expect((await call(guest, "/api/customer/status", { code })).body).toEqual({ available: false });

    await service.updateBusiness(pool, a.admin.staff, { customerStatusEnabled: true });
    expect((await call(guest, "/api/customer/status", { code })).body).toEqual({ available: true, state: "received" });
  });

  test("a wrong code is not found and ten wrong codes lock the user out", async () => {
    const a = await tenant();
    const guesser = 9_700_300;
    expect((await call(guesser, "/api/customer/order", { code: `${a.businessId}-00000000` })).status).toBe(404);
    for (let i = 1; i < 10; i++) await call(guesser, "/api/customer/order", { code: `${a.businessId}-0000000${i}` });
    const locked = await call(guesser, "/api/customer/order", { code: "1-ffffffff" });
    expect(locked.status).toBe(400);
    expect(locked.body.error).toContain("Demasiados intentos");
  });
});
