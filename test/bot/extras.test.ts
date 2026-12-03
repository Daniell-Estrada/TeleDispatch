import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { createBot } from "../../src/bot";
import * as service from "../../src/domain/services";
import { resetDatabase, seedTenant, testPool } from "../auth/seed";
import { botHarness } from "../helpers/bot";

let pool: Pool;
let n = 0;

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
});
afterAll(async () => {
  await pool.end();
});

const tenant = () => seedTenant(pool, `Extra ${++n}`);

describe("customer notices", () => {
  test("the customer hears about each state change only when the business enabled notices", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    const staff = a.employee.telegramId;
    await h.say(staff, "/dispatch");
    await h.tap(staff, "Pasar a preparación");
    expect(h.to(a.customerTelegramId)).toHaveLength(0);

    await service.updateBusiness(pool, a.admin.staff, { customerStatusEnabled: true });
    await h.tap(staff, "Marcar listo");
    expect(h.last(a.customerTelegramId)).toContain("listo para recoger");

    await h.tap(staff, "Asignar domiciliario");
    await h.tap(staff, "Domiciliario");
    await h.tap(staff, "Confirmar");
    expect(h.last(a.customerTelegramId)).toContain("asignado a un domiciliario");

    await h.say(a.driver.telegramId, "/deliveries");
    await h.tap(a.driver.telegramId, "Salí a entregar");
    expect(h.last(a.customerTelegramId)).toContain("en camino");
    await h.tap(a.driver.telegramId, "Marcar entregado");
    expect(h.last(a.customerTelegramId)).toContain("entregado");
  });

  test("a customer who blocked the bot does not break the staff action", async () => {
    const a = await tenant();
    await service.updateBusiness(pool, a.admin.staff, { customerStatusEnabled: true });
    const h = botHarness(pool);
    h.unreachable.add(a.customerTelegramId);
    await h.say(a.employee.telegramId, "/dispatch");
    await h.tap(a.employee.telegramId, "Pasar a preparación");
    expect(h.last(a.employee.telegramId)).toContain("en preparación");
  });
});

describe("code guessing limit", () => {
  test("ten wrong codes block further attempts, a valid code still works for other users", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    const guesser = 9_500_001;
    for (let i = 0; i < 10; i++) await h.say(guesser, `/confirm ${a.businessId}-0000000${i}`);
    await h.say(guesser, "/confirm 1-ffffffff");
    expect(h.last(guesser)).toContain("Demasiados intentos");
    await h.say(guesser, "/status 1-ffffffff");
    expect(h.last(guesser)).toContain("Demasiados intentos");
    await h.say(9_500_002, "/confirm 1-ffffffff");
    expect(h.last(9_500_002)).not.toContain("Demasiados intentos");
  });
});

describe("role menu", () => {
  test("/help sets the commands menu of that chat to the role's commands", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    await h.say(a.driver.telegramId, "/help");
    const call = h.calls.find((c) => c.method === "setMyCommands")!;
    const commands = (call.payload as { commands: { command: string }[] }).commands.map((c) => c.command);
    expect(commands).toContain("deliveries");
    expect(commands).not.toContain("zones");
  });

  test("/help opens the panel from the menu button only for admins and employees", async () => {
    const a = await tenant();
    const h = botHarness(pool, "https://panel.example");
    const menuOf = async (telegramId: number) => {
      await h.say(telegramId, "/help");
      const call = h.calls.filter((c) => c.method === "setChatMenuButton").at(-1)!;
      const { chat_id, menu_button } = call.payload as { chat_id: number; menu_button: { type: string; web_app?: { url: string } } };
      expect(chat_id).toBe(telegramId);
      return menu_button;
    };
    expect(await menuOf(a.admin.telegramId)).toMatchObject({ type: "web_app", web_app: { url: "https://panel.example" } });
    expect(await menuOf(a.employee.telegramId)).toMatchObject({ type: "web_app" });
    expect(await menuOf(a.driver.telegramId)).toEqual({ type: "commands" });
  });
});

describe("resilience", () => {
  test("a database outage answers with a generic notice and the bot keeps handling updates", async () => {
    const broken = new Proxy(pool, {
      get: (target, prop) => (prop === "connect" || prop === "query" ? () => Promise.reject(new Error("db down")) : Reflect.get(target, prop)),
    }) as Pool;
    const h = botHarness(broken);
    const silenced = console.error;
    console.error = () => undefined;
    try {
      // bot.start() hands every failed update to bot.errorHandler; handleUpdate alone rethrows
      const run = (text: string) => h.say(1234, text).catch((error) => h.bot.errorHandler(error));
      await run("/zones");
      expect(h.last(1234)).toContain("error inesperado");
      await run("/help");
      expect(h.to(1234).length).toBeGreaterThanOrEqual(2);
    } finally {
      console.error = silenced;
    }
  });

  test("a double tap on Confirmar stores a single order", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    const from = a.employee.telegramId;
    await h.say(from, "/neworder");
    for (const answer of ["Laura Gómez", "3115550002", "2 arepas", "Calle 9 # 1-1"]) await h.say(from, answer);
    await h.tap(from, "Centro");
    await h.say(from, "-");
    await h.say(from, "efectivo");
    const confirm = h.find(from, "Confirmar");
    await Promise.all([h.press(from, confirm), h.press(from, confirm)]);
    const stored = await pool.query("SELECT count(*)::int AS n FROM orders WHERE business_id = $1 AND address = 'Calle 9 # 1-1'", [a.businessId]);
    expect(stored.rows[0].n).toBe(1);
  });

  test("two staff members advancing the same order at once move it a single step", async () => {
    const a = await tenant();
    const results = await Promise.allSettled([
      service.advanceOrder(pool, a.admin.staff, a.orderId),
      service.advanceOrder(pool, a.employee.staff, a.orderId),
    ]);
    const state = (await pool.query("SELECT state FROM orders WHERE id = $1", [a.orderId])).rows[0].state;
    const moved = results.filter((r) => r.status === "fulfilled").length;
    expect(["in_preparation", "ready_for_pickup"]).toContain(state);
    expect(moved).toBe(state === "in_preparation" ? 1 : 2);
  });
});

describe("tampered callbacks and cross-customer access", () => {
  test("a manipulated callback from the wrong role is refused and changes nothing", async () => {
    const a = await tenant();
    await pool.query("UPDATE orders SET state = 'ready_for_pickup' WHERE id = $1", [a.orderId]);
    const h = botHarness(pool);
    await h.press(a.driver.telegramId, `dispatch:ok:${a.orderId}:${a.driverId}`);
    expect(h.last(a.driver.telegramId)).toContain("Permiso denegado");
    await h.press(a.employee.telegramId, `driver:go:${a.orderId}`);
    expect(h.last(a.employee.telegramId)).toContain("Permiso denegado");
    const row = (await pool.query("SELECT state, driver_id FROM orders WHERE id = $1", [a.orderId])).rows[0];
    expect(row).toEqual({ state: "ready_for_pickup", driver_id: null });
  });

  test("another customer cannot use a code that belongs to someone else", async () => {
    const a = await tenant();
    const code = await service.getConfirmationCode(pool, a.admin.staff, a.orderId);
    const h = botHarness(pool);
    await h.say(a.customerTelegramId, `/confirm ${code}`);
    await h.tap(a.customerTelegramId, "Confirmar pedido");
    const stranger = 9_600_001;
    await h.say(stranger, `/confirm ${code}`);
    expect(h.last(stranger)).toContain("ya está vinculado");
    await h.say(stranger, `/status ${code}`);
    expect(h.last(stranger)).toContain("ya está vinculado");
  });
});

describe("report date boundaries", () => {
  test("a one-day range keeps 23:59:59-05 and drops the next midnight; bad dates are refused", async () => {
    const a = await tenant();
    const insert = (at: string, address: string) =>
      pool.query(
        `INSERT INTO orders (business_id, customer_id, zone_id, items, address, payment_method, fee, created_by, created_at)
         VALUES ($1, $2, $3, 'x', $4, 'cash', 0, $5, $6)`,
        [a.businessId, a.customerId, a.zoneId, address, a.admin.staff.userId, at],
      );
    await insert("2026-11-01T00:00:00-05:00", "Limite A");
    await insert("2026-11-01T23:59:59-05:00", "Limite B");
    await insert("2026-11-02T00:00:00-05:00", "Limite C");
    const h = botHarness(pool);
    const admin = a.admin.telegramId;
    await h.say(admin, "/reports");
    await h.tap(admin, "Rango");
    await h.say(admin, "2026-11-01 2026-11-01");
    const report = h.last(admin);
    expect(report).toContain("Limite A");
    expect(report).toContain("Limite B");
    expect(report).not.toContain("Limite C");
    await h.tap(admin, "Rango");
    await h.say(admin, "2026-02-30 2026-03-01");
    expect(h.last(admin)).toContain("Fecha no válida");
    await h.say(admin, "2026-11-05 2026-11-01");
    expect(h.last(admin)).toContain("no puede ser anterior");
  });
});
