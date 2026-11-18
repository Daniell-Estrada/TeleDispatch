import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Bot } from "grammy";
import type { Pool } from "pg";
import { createBot } from "../../src/bot";
import * as service from "../../src/domain/services";
import { AlreadyRegisteredError, PermissionDeniedError } from "../../src/shared/auth";
import { resetDatabase, seedTenant, snapshot, testPool } from "../auth/seed";

let pool: Pool;
let tenant: Awaited<ReturnType<typeof seedTenant>>;

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
  tenant = await seedTenant(pool, "Existing");
});

afterAll(async () => {
  await pool.end();
});

function botWithOutbox(): { bot: Bot; replies: string[]; say: (from: number, text: string) => Promise<void> } {
  const bot = createBot("123:test", pool);
  const replies: string[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    if (method === "sendMessage") replies.push((payload as { text: string }).text);
    return { ok: true, result: true } as never;
  });
  bot.botInfo = { id: 1, is_bot: true, first_name: "t", username: "t_bot" } as Bot["botInfo"];
  let updateId = 0;
  const say = (from: number, text: string) =>
    bot.handleUpdate({
      update_id: ++updateId,
      message: {
        message_id: updateId,
        date: 0,
        chat: { id: from, type: "private", first_name: "u" },
        from: { id: from, is_bot: false, first_name: "u" },
        text,
        ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.length }] } : {}),
      },
    });
  return { bot, replies, say };
}

async function count(sql: string, params: unknown[]): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(sql, params);
  return rows[0]!.n;
}

describe("/start bootstrap", () => {
  test("creates exactly one business and one admin membership", async () => {
    const telegramId = 777_001;
    const { say, replies } = botWithOutbox();
    await say(telegramId, "/start");
    await say(telegramId, "Panaderia Luz");
    await say(telegramId, "Calle 10 #5-5");
    await say(telegramId, "3001234567");
    expect(replies.at(-1)).toContain("Panaderia Luz");

    const rows = await pool.query(
      `SELECT b.name, b.address, b.phone, m.role FROM memberships m
         JOIN users u ON u.id = m.user_id JOIN businesses b ON b.id = m.business_id
        WHERE u.telegram_id = $1`,
      [telegramId],
    );
    expect(rows.rows).toEqual([{ name: "Panaderia Luz", address: "Calle 10 #5-5", phone: "3001234567", role: "admin" }]);

    await say(telegramId, "/start");
    expect(await count("SELECT count(*)::int AS n FROM businesses WHERE name = 'Panaderia Luz'", [])).toBe(1);
  });

  test("a second creation for the same Telegram user is rejected and adds nothing", async () => {
    const telegramId = 777_002;
    const input = { name: "Una", address: "Calle 1", contact: "300" };
    await service.createBusiness(pool, telegramId, input);
    const before = await count("SELECT count(*)::int AS n FROM businesses", []);
    const error = await service.createBusiness(pool, telegramId, input).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(AlreadyRegisteredError);
    expect(await count("SELECT count(*)::int AS n FROM businesses", [])).toBe(before);
  });

  test("concurrent creations for one Telegram user yield a single business", async () => {
    const telegramId = 777_003;
    const input = { name: "Carrera", address: "Calle 2", contact: "300" };
    const results = await Promise.allSettled([
      service.createBusiness(pool, telegramId, input),
      service.createBusiness(pool, telegramId, input),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await count("SELECT count(*)::int AS n FROM businesses WHERE name = 'Carrera'", [])).toBe(1);
  });
});

describe("business configuration", () => {
  test("admin edit of opening hours and parameters is returned by a read", async () => {
    const hours = { mon: "08:00-18:00", sat: "09:00-13:00" };
    await service.updateBusiness(pool, tenant.admin.staff, {
      hours,
      orderCutoffTime: "17:30",
      customerStatusEnabled: true,
      name: "Renamed",
      address: "Calle 99",
      phone: "3110000000",
    });
    const business = await service.getBusiness(pool, tenant.admin.staff);
    expect(business).toMatchObject({
      name: "Renamed",
      address: "Calle 99",
      phone: "3110000000",
      hours,
      parameters: { order_cutoff_time: "17:30" },
      customer_status_enabled: true,
    });
  });

  test("an invalid cutoff time is rejected", async () => {
    const error = await service.updateBusiness(pool, tenant.admin.staff, { orderCutoffTime: "25:99" }).then(() => null, (e: unknown) => e);
    expect(error).not.toBeNull();
  });

  for (const role of ["employee", "driver"] as const) {
    test(`a ${role} edit is rejected with a permission error and changes nothing`, async () => {
      const before = await snapshot(pool, tenant.businessId);
      const actor = tenant[role].staff;
      const edit = service.updateBusiness(pool, actor, { name: "Hacked", hours: { mon: "00:00-23:59" }, customerStatusEnabled: false });
      expect(await edit.then(() => null, (e: unknown) => e)).toBeInstanceOf(PermissionDeniedError);
      const read = service.getBusiness(pool, actor);
      expect(await read.then(() => null, (e: unknown) => e)).toBeInstanceOf(PermissionDeniedError);
      expect(await snapshot(pool, tenant.businessId)).toEqual(before);
    });
  }
});
