import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { ZodError } from "zod";
import * as service from "../../src/domain/services";
import { NotFoundError, PermissionDeniedError, ValidationError } from "../../src/shared/auth";
import { resetDatabase, seedTenant, testPool } from "../auth/seed";

let pool: Pool;
let a: Awaited<ReturnType<typeof seedTenant>>;
let b: Awaited<ReturnType<typeof seedTenant>>;
let nextTelegramId = 9_000_000;

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
  a = await seedTenant(pool, "A");
  b = await seedTenant(pool, "B");
});

afterAll(async () => {
  await pool.end();
});

async function membershipsOf(telegramId: number) {
  const { rows } = await pool.query(
    "SELECT m.business_id, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.telegram_id = $1",
    [telegramId],
  );
  return rows;
}

describe("linking", () => {
  test("admin links an employee", async () => {
    const telegramId = nextTelegramId++;
    const membership = await service.addMember(pool, a.admin.staff, telegramId, "employee");
    expect(membership).toMatchObject({ business_id: a.businessId, role: "employee" });
    expect(await membershipsOf(telegramId)).toEqual([{ business_id: a.businessId, role: "employee" }]);
  });

  test("admin links a driver and sees it in the active list with its availability", async () => {
    const telegramId = nextTelegramId++;
    await service.addMember(pool, a.admin.staff, telegramId, "driver");
    const drivers = await service.listDrivers(pool, a.admin.staff);
    const linked = drivers.filter((driver) => driver.active).find((driver) => driver.telegram_id === telegramId);
    expect(linked).toMatchObject({ active: true, availability: "offline" });
  });

  test("admin deactivates and reactivates a driver", async () => {
    const telegramId = nextTelegramId++;
    await service.addMember(pool, a.admin.staff, telegramId, "driver");
    const find = async () =>
      (await service.listDrivers(pool, a.admin.staff)).find((driver) => driver.telegram_id === telegramId)!;
    const driver = await find();
    await service.setDriverActive(pool, a.admin.staff, driver.id, false);
    expect((await find()).active).toBe(false);
    await service.setDriverActive(pool, a.admin.staff, driver.id, true);
    expect((await find()).active).toBe(true);
  });

  test("linking the same user twice in one business is a validation error", async () => {
    const telegramId = nextTelegramId++;
    await service.addMember(pool, a.admin.staff, telegramId, "employee");
    await expect(service.addMember(pool, a.admin.staff, telegramId, "driver")).rejects.toBeInstanceOf(ValidationError);
  });

  test("invalid Telegram ids are rejected", async () => {
    for (const invalid of [Number.NaN, 1.5, -3, 0]) {
      await expect(service.addMember(pool, a.admin.staff, invalid, "driver")).rejects.toBeInstanceOf(ZodError);
    }
  });
});

describe("a driver belongs to one business", () => {
  test("a driver of one business cannot be linked to a second business", async () => {
    const telegramId = nextTelegramId++;
    await service.addMember(pool, a.admin.staff, telegramId, "driver");
    await expect(service.addMember(pool, b.admin.staff, telegramId, "driver")).rejects.toBeInstanceOf(ValidationError);
    await expect(service.addMember(pool, b.admin.staff, telegramId, "employee")).rejects.toBeInstanceOf(ValidationError);
    expect(await membershipsOf(telegramId)).toEqual([{ business_id: a.businessId, role: "driver" }]);
    expect((await service.listDrivers(pool, b.admin.staff)).map((d) => d.telegram_id)).not.toContain(telegramId);
  });

  test("an employee of one business cannot be linked as a driver of another", async () => {
    const telegramId = nextTelegramId++;
    await service.addMember(pool, a.admin.staff, telegramId, "employee");
    await expect(service.addMember(pool, b.admin.staff, telegramId, "driver")).rejects.toBeInstanceOf(ValidationError);
    expect(await membershipsOf(telegramId)).toEqual([{ business_id: a.businessId, role: "employee" }]);
  });
});

describe("permissions", () => {
  test("employee and driver cannot link members or manage drivers", async () => {
    for (const actor of [a.employee.staff, a.driver.staff]) {
      await expect(service.addMember(pool, actor, nextTelegramId++, "driver")).rejects.toBeInstanceOf(PermissionDeniedError);
      await expect(service.listDrivers(pool, actor)).rejects.toBeInstanceOf(PermissionDeniedError);
      await expect(service.setDriverActive(pool, actor, a.driverId, false)).rejects.toBeInstanceOf(PermissionDeniedError);
    }
  });

  test("a customer cannot link members", async () => {
    await expect(service.addMember(pool, a.customer, nextTelegramId++, "driver")).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("tenant isolation", () => {
  test("drivers and memberships of another business are invisible and untouchable", async () => {
    const drivers = await service.listDrivers(pool, b.admin.staff);
    expect(drivers.map((driver) => driver.id)).toContain(b.driverId);
    expect(drivers.map((driver) => driver.id)).not.toContain(a.driverId);
    await expect(service.setDriverActive(pool, b.admin.staff, a.driverId, false)).rejects.toBeInstanceOf(NotFoundError);
    const { rows } = await pool.query("SELECT active FROM drivers WHERE id = $1", [a.driverId]);
    expect(rows[0].active).toBe(true);
  });

  test("a membership linked by one business never lands in another", async () => {
    const telegramId = nextTelegramId++;
    await service.addMember(pool, b.admin.staff, telegramId, "employee");
    const memberships = await membershipsOf(telegramId);
    expect(memberships.map((membership) => membership.business_id)).toEqual([b.businessId]);
  });
});
