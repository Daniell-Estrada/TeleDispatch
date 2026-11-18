import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import { ZodError } from "zod";
import * as service from "../../src/domain/services";
import { NotFoundError, PermissionDeniedError, ValidationError } from "../../src/shared/auth";
import { resetDatabase, seedTenant, testPool } from "../auth/seed";

let pool: Pool;
let a: Awaited<ReturnType<typeof seedTenant>>;
let b: Awaited<ReturnType<typeof seedTenant>>;

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
  a = await seedTenant(pool, "A");
  b = await seedTenant(pool, "B");
});

afterAll(async () => {
  await pool.end();
});

describe("fee lookup", () => {
  test("active zone returns its fee", async () => {
    expect(await service.getZoneFee(pool, a.admin.staff, a.zoneId)).toEqual({ covered: true, fee: 3000 });
  });

  test("deactivated zone returns no coverage and reactivation restores the fee", async () => {
    const zone = await service.createZone(pool, a.admin.staff, "Laureles");
    await service.setZoneFee(pool, a.admin.staff, zone!.id, 4500, "Solo hasta las 9 pm");
    await service.setZoneActive(pool, a.admin.staff, zone!.id, false);
    expect(await service.getZoneFee(pool, a.employee.staff, zone!.id)).toEqual({ covered: false });
    await service.setZoneActive(pool, a.admin.staff, zone!.id, true);
    expect(await service.getZoneFee(pool, a.employee.staff, zone!.id)).toEqual({ covered: true, fee: 4500 });
  });

  test("active zone without a rate rule has no coverage", async () => {
    const zone = await service.createZone(pool, a.admin.staff, "Sin tarifa");
    expect(await service.getZoneFee(pool, a.admin.staff, zone!.id)).toEqual({ covered: false });
  });

  test("setting the fee again replaces the previous one", async () => {
    await service.setZoneFee(pool, a.admin.staff, a.zoneId, 3500, "Lluvia");
    expect(await service.getZoneFee(pool, a.admin.staff, a.zoneId)).toEqual({ covered: true, fee: 3500 });
    const zone = (await service.listZones(pool, a.admin.staff)).find((z) => z.id === a.zoneId);
    expect(zone).toMatchObject({ fee: 3500, conditions: "Lluvia" });
  });

  test("unknown zone is not found", async () => {
    await expect(service.getZoneFee(pool, a.admin.staff, 999_999)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("zone names", () => {
  test("duplicate name in the same business is a validation error", async () => {
    await expect(service.createZone(pool, a.admin.staff, "Centro")).rejects.toThrow(ValidationError);
  });

  test("renaming onto an existing name is a validation error", async () => {
    const zone = await service.createZone(pool, a.admin.staff, "Poblado");
    await expect(service.renameZone(pool, a.admin.staff, zone!.id, "Centro")).rejects.toBeInstanceOf(ValidationError);
    const renamed = await service.renameZone(pool, a.admin.staff, zone!.id, "El Poblado");
    expect(renamed.name).toBe("El Poblado");
  });

  test("the same name is allowed in another business", async () => {
    const zone = await service.createZone(pool, b.admin.staff, "Poblado");
    expect(zone!.name).toBe("Poblado");
  });

  test("blank name and negative fee are rejected", async () => {
    await expect(service.createZone(pool, a.admin.staff, "   ")).rejects.toBeInstanceOf(ZodError);
    await expect(service.setZoneFee(pool, a.admin.staff, a.zoneId, -1)).rejects.toBeInstanceOf(ZodError);
    await expect(service.setZoneFee(pool, a.admin.staff, a.zoneId, Number.NaN)).rejects.toBeInstanceOf(ZodError);
  });
});

describe("tenant isolation", () => {
  test("zones and rate rules of another business are invisible and untouchable", async () => {
    const zones = await service.listZones(pool, b.admin.staff);
    expect(zones.every((zone) => zone.business_id === b.businessId)).toBe(true);
    expect(zones.map((zone) => zone.id)).not.toContain(a.zoneId);
    await expect(service.getZoneFee(pool, b.admin.staff, a.zoneId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.setZoneFee(pool, b.admin.staff, a.zoneId, 1)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.setZoneActive(pool, b.admin.staff, a.zoneId, false)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.renameZone(pool, b.admin.staff, a.zoneId, "X")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("permissions", () => {
  test("employee and driver cannot configure zones", async () => {
    for (const actor of [a.employee.staff, a.driver.staff]) {
      await expect(service.createZone(pool, actor, "Prohibida")).rejects.toBeInstanceOf(PermissionDeniedError);
      await expect(service.renameZone(pool, actor, a.zoneId, "X")).rejects.toBeInstanceOf(PermissionDeniedError);
      await expect(service.setZoneActive(pool, actor, a.zoneId, false)).rejects.toBeInstanceOf(PermissionDeniedError);
      await expect(service.setZoneFee(pool, actor, a.zoneId, 1)).rejects.toBeInstanceOf(PermissionDeniedError);
      await expect(service.listZones(pool, actor)).rejects.toBeInstanceOf(PermissionDeniedError);
    }
  });

  test("driver and customer cannot read fees", async () => {
    await expect(service.getZoneFee(pool, a.driver.staff, a.zoneId)).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(service.getZoneFee(pool, a.customer, a.zoneId)).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});
