import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";
import * as service from "../../src/domain/services";
import { resetDatabase, seedTenant, testPool } from "../auth/seed";
import { botHarness } from "../helpers/bot";

let pool: Pool;
let nextTenant = 0;
let nextTelegramId = 9_000_000;

beforeAll(async () => {
  pool = testPool();
  await resetDatabase(pool);
});

afterAll(async () => {
  await pool.end();
});

const tenant = () => seedTenant(pool, `Flow ${++nextTenant}`);

async function rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(sql, params)).rows as T[];
}

async function orderState(orderId: number): Promise<{ state: string; driver_id: number | null; confirmed_at: Date | null }> {
  return (await rows<{ state: string; driver_id: number | null; confirmed_at: Date | null }>(
    "SELECT state, driver_id, confirmed_at FROM orders WHERE id = $1",
    [orderId],
  ))[0]!;
}

async function eventCount(orderId: number): Promise<number> {
  return (await rows<{ n: number }>("SELECT count(*)::int AS n FROM order_events WHERE order_id = $1", [orderId]))[0]!.n;
}

describe("zones flow", () => {
  test("admin creates a zone, sets its fee and deactivates it", async () => {
    const a = await tenant();
    const admin = a.admin.telegramId;
    const { say, tap, last } = botHarness(pool);
    await say(admin, "/zones");
    expect(last(admin)).toContain("Centro");
    await tap(admin, "Nueva zona");
    await say(admin, "Norte");
    expect(last(admin)).toContain("Norte - activa, sin tarifa");
    await tap(admin, "Tarifa Norte");
    await say(admin, "4500");
    expect(last(admin)).toContain("condiciones");
    await say(admin, "solo de día");
    expect(last(admin)).toContain("Norte - activa, tarifa $4.500 (solo de día)");
    await tap(admin, "Desactivar Norte");
    expect(last(admin)).toContain("Norte - inactiva");
    const zone = await rows("SELECT z.name, z.active, r.fee::int AS fee, r.conditions FROM zones z JOIN rate_rules r ON r.zone_id = z.id WHERE z.business_id = $1 AND z.name = 'Norte'", [a.businessId]);
    expect(zone).toEqual([{ name: "Norte", active: false, fee: 4500, conditions: "solo de día" }]);
  });

  test("an employee is denied and a duplicate name is rejected", async () => {
    const a = await tenant();
    const harness = botHarness(pool);
    await harness.say(a.employee.telegramId, "/zones");
    expect(harness.last(a.employee.telegramId)).toContain("Permiso denegado");
    await harness.press(a.employee.telegramId, "zone:new");
    await harness.say(a.employee.telegramId, "Hack");
    expect(harness.last(a.employee.telegramId)).toContain("Permiso denegado");
    await harness.press(a.admin.telegramId, "zone:new");
    await harness.say(a.admin.telegramId, "Centro");
    expect(harness.last(a.admin.telegramId)).toContain("Ya existe una zona");
    expect(await rows("SELECT name FROM zones WHERE business_id = $1 ORDER BY id", [a.businessId])).toEqual([{ name: "Centro" }]);
  });
});

describe("staff flow", () => {
  test("admin links a driver and deactivates it", async () => {
    const a = await tenant();
    const admin = a.admin.telegramId;
    const newDriver = nextTelegramId++;
    const { say, tap, last } = botHarness(pool);
    await say(admin, "/staff");
    await tap(admin, "Vincular domiciliario");
    await say(admin, String(newDriver));
    expect(last(admin)).toContain(`${newDriver} - activo`);
    const linked = await rows(
      "SELECT m.role, d.active FROM users u JOIN memberships m ON m.user_id = u.id JOIN drivers d ON d.membership_id = m.id WHERE u.telegram_id = $1",
      [newDriver],
    );
    expect(linked).toEqual([{ role: "driver", active: true }]);
    await tap(admin, `Desactivar ${newDriver}`);
    expect(last(admin)).toContain(`${newDriver} - inactivo`);
    expect(await rows("SELECT d.active FROM drivers d JOIN memberships m ON m.id = d.membership_id JOIN users u ON u.id = m.user_id WHERE u.telegram_id = $1", [newDriver])).toEqual([{ active: false }]);
  });

  test("an invalid id and an employee are rejected without linking anyone", async () => {
    const a = await tenant();
    const before = await rows("SELECT count(*)::int AS n FROM memberships WHERE business_id = $1", [a.businessId]);
    const { say, press, last } = botHarness(pool);
    await say(a.employee.telegramId, "/staff");
    expect(last(a.employee.telegramId)).toContain("Permiso denegado");
    await press(a.employee.telegramId, "staff:add:driver");
    await say(a.employee.telegramId, String(nextTelegramId++));
    expect(last(a.employee.telegramId)).toContain("Permiso denegado");
    await press(a.admin.telegramId, "staff:add:employee");
    await say(a.admin.telegramId, "abc");
    expect(last(a.admin.telegramId)).toContain("Valor no válido");
    expect(await rows("SELECT count(*)::int AS n FROM memberships WHERE business_id = $1", [a.businessId])).toEqual(before);
  });
});

describe("order registration flow", () => {
  async function fillForm(h: ReturnType<typeof botHarness>, from: number, phone: string) {
    await h.say(from, "/neworder");
    await h.say(from, "Carlos Ruiz");
    await h.say(from, phone);
    await h.say(from, "3 empanadas");
    await h.say(from, "Carrera 7 #8-9");
    await h.tap(from, "Centro");
  }

  test("an employee completes the form and confirms; the order is stored with its first event", async () => {
    const a = await tenant();
    const from = a.employee.telegramId;
    const h = botHarness(pool);
    await fillForm(h, from, "3105550001");
    expect(h.to(from).some((message) => message.text.includes("tarifa de domicilio es $3.000"))).toBe(true);
    await h.say(from, "-");
    await h.say(from, "efectivo");
    expect(h.last(from)).toContain("Resumen del pedido");
    await h.tap(from, "Confirmar");
    expect(h.last(from)).toContain("Código para el cliente");
    const stored = await rows(
      "SELECT o.items, o.address, o.fee::int AS fee, o.state, o.notes, c.name, c.phone FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.business_id = $1 AND c.phone = '3105550001'",
      [a.businessId],
    );
    expect(stored).toEqual([{ items: "3 empanadas", address: "Carrera 7 #8-9", fee: 3000, state: "received", notes: null, name: "Carlos Ruiz", phone: "3105550001" }]);
    expect(await rows("SELECT e.to_state FROM order_events e JOIN orders o ON o.id = e.order_id JOIN customers c ON c.id = o.customer_id WHERE c.phone = '3105550001'")).toEqual([{ to_state: "received" }]);
  });

  test("cancelling by command or by button leaves no order, and a driver cannot start the form", async () => {
    const a = await tenant();
    const from = a.employee.telegramId;
    const before = await rows("SELECT count(*)::int AS n FROM orders WHERE business_id = $1", [a.businessId]);
    const h = botHarness(pool);
    await fillForm(h, from, "3105550002");
    await h.say(from, "-");
    await h.say(from, "/cancel");
    expect(h.last(from)).toContain("Pedido cancelado");
    await h.press(from, "order:confirm");
    await fillForm(h, from, "3105550003");
    await h.say(from, "-");
    await h.say(from, "tarjeta");
    await h.tap(from, "Cancelar");
    expect(h.last(from)).toContain("Pedido cancelado");
    await h.press(from, "order:confirm");
    await h.say(a.driver.telegramId, "/neworder");
    expect(h.last(a.driver.telegramId)).toContain("Permiso denegado");
    expect(await rows("SELECT count(*)::int AS n FROM orders WHERE business_id = $1", [a.businessId])).toEqual(before);
    expect(await rows("SELECT count(*)::int AS n FROM customers WHERE phone IN ('3105550002', '3105550003')")).toEqual([{ n: 0 }]);
  });

  test("a zone without coverage is refused and no order is stored", async () => {
    const a = await tenant();
    const from = a.employee.telegramId;
    await service.createZone(pool, a.admin.staff, "Sin tarifa");
    const h = botHarness(pool);
    await h.say(from, "/neworder");
    await h.say(from, "Ana");
    await h.say(from, "3105550004");
    await h.say(from, "1 jugo");
    await h.say(from, "Calle 1");
    await h.tap(from, "Sin tarifa");
    expect(h.last(from)).toContain("no tiene cobertura");
    expect(await rows("SELECT count(*)::int AS n FROM customers WHERE phone = '3105550004'")).toEqual([{ n: 0 }]);
  });
});

describe("dispatch flow", () => {
  test("advance, pick a driver and confirm notifies the driver exactly once", async () => {
    const a = await tenant();
    const admin = a.admin.telegramId;
    const h = botHarness(pool);
    await h.say(admin, "/dispatch");
    expect(h.last(admin)).toContain("2 pizzas - recibido");
    await h.tap(admin, "Pasar a preparación");
    expect(h.last(admin)).toContain("en preparación");
    await h.say(admin, "/dispatch");
    await h.tap(admin, "Marcar listo para recoger");
    expect(h.last(admin)).toContain("listo para recoger");
    await h.say(admin, "/dispatch");
    await h.tap(admin, "Asignar domiciliario");
    await h.press(admin, `dispatch:pick:${a.orderId}:${a.driverId}`);
    expect(h.last(admin)).toContain("¿Asignar");
    await h.tap(admin, "Confirmar");
    expect(h.last(admin)).toContain("Se le notificó");
    expect(await orderState(a.orderId)).toMatchObject({ state: "assigned", driver_id: a.driverId });
    expect(h.to(a.driver.telegramId)).toHaveLength(1);
    expect(h.last(a.driver.telegramId)).toContain("Se te asignó un pedido: 2 pizzas");
    expect(await rows("SELECT from_state, to_state FROM order_events WHERE order_id = $1 ORDER BY id", [a.orderId])).toEqual([
      { from_state: null, to_state: "received" },
      { from_state: "received", to_state: "in_preparation" },
      { from_state: "in_preparation", to_state: "ready_for_pickup" },
      { from_state: "ready_for_pickup", to_state: "assigned" },
    ]);
  });

  test("declining the confirmations changes nothing and notifies nobody", async () => {
    const a = await tenant();
    const admin = a.admin.telegramId;
    await service.advanceOrder(pool, a.admin.staff, a.orderId);
    await service.advanceOrder(pool, a.admin.staff, a.orderId);
    const events = await eventCount(a.orderId);
    const h = botHarness(pool);
    await h.say(admin, "/dispatch");
    await h.tap(admin, "Asignar domiciliario");
    await h.press(admin, `dispatch:pick:${a.orderId}:${a.driverId}`);
    await h.tap(admin, "Cancelar");
    expect(h.last(admin)).toContain("No se hizo ningún cambio");
    await h.tap(admin, "Cancelar pedido");
    expect(h.last(admin)).toContain("¿Cancelar este pedido");
    await h.tap(admin, "Conservar");
    expect(h.last(admin)).toContain("No se hizo ningún cambio");
    expect(await orderState(a.orderId)).toMatchObject({ state: "ready_for_pickup", driver_id: null });
    expect(await eventCount(a.orderId)).toBe(events);
    expect(h.to(a.driver.telegramId)).toHaveLength(0);
  });

  test("confirming a cancellation cancels the order", async () => {
    const a = await tenant();
    const admin = a.admin.telegramId;
    const h = botHarness(pool);
    await h.say(admin, "/dispatch");
    await h.tap(admin, "Cancelar pedido");
    await h.tap(admin, "Cancelar pedido");
    expect(h.last(admin)).toContain("cancelado");
    expect((await orderState(a.orderId)).state).toBe("cancelled");
  });

  test("the dispatcher is told when the driver cannot be notified, and a driver cannot dispatch", async () => {
    const a = await tenant();
    const admin = a.admin.telegramId;
    await service.advanceOrder(pool, a.admin.staff, a.orderId);
    await service.advanceOrder(pool, a.admin.staff, a.orderId);
    const h = botHarness(pool);
    h.unreachable.add(a.driver.telegramId);
    await h.press(admin, `dispatch:ok:${a.orderId}:${a.driverId}`);
    expect(h.last(admin)).toContain("no se pudo notificar");
    expect(await orderState(a.orderId)).toMatchObject({ state: "assigned", driver_id: a.driverId });
    h.unreachable.clear();
    await h.say(a.driver.telegramId, "/dispatch");
    expect(h.last(a.driver.telegramId)).toContain("Permiso denegado");
    await h.press(a.driver.telegramId, `dispatch:ok:${a.orderId}:${a.otherDriverId}`);
    expect(h.last(a.driver.telegramId)).toContain("Permiso denegado");
    expect(await orderState(a.orderId)).toMatchObject({ driver_id: a.driverId });
  });
});

describe("driver flow", () => {
  async function assigned() {
    const a = await tenant();
    await service.advanceOrder(pool, a.admin.staff, a.orderId);
    await service.advanceOrder(pool, a.admin.staff, a.orderId);
    await service.assignOrder(pool, a.admin.staff, a.orderId, a.driverId);
    return a;
  }

  test("the driver lists deliveries, marks on the way and delivered, and stores a novelty", async () => {
    const a = await assigned();
    const driver = a.driver.telegramId;
    const h = botHarness(pool);
    await h.say(driver, "/deliveries");
    expect(h.last(driver)).toContain("2 pizzas - por recoger");
    await h.tap(driver, "Reportar novedad");
    await h.say(driver, "El cliente no contesta");
    expect(h.last(driver)).toContain("Novedad registrada");
    await h.press(driver, `driver:go:${a.orderId}`);
    expect(h.last(driver)).toContain("En camino: 2 pizzas");
    expect((await orderState(a.orderId)).state).toBe("on_the_way");
    await h.press(driver, `driver:done:${a.orderId}`);
    expect(h.last(driver)).toContain("Entregado: 2 pizzas");
    expect((await orderState(a.orderId)).state).toBe("delivered");
    expect(await rows("SELECT note FROM order_events WHERE order_id = $1 AND note IS NOT NULL", [a.orderId])).toEqual([{ note: "El cliente no contesta" }]);
  });

  test("another driver sees nothing and an employee cannot change the delivery state", async () => {
    const a = await assigned();
    const h = botHarness(pool);
    await h.say(a.otherDriver.telegramId, "/deliveries");
    expect(h.last(a.otherDriver.telegramId)).toContain("No tienes pedidos asignados");
    await h.press(a.otherDriver.telegramId, `driver:go:${a.orderId}`);
    expect(h.last(a.otherDriver.telegramId)).toContain("No se encontró");
    await h.press(a.employee.telegramId, `driver:go:${a.orderId}`);
    expect(h.last(a.employee.telegramId)).toContain("Permiso denegado");
    expect((await orderState(a.orderId)).state).toBe("assigned");
  });
});

describe("customer flow", () => {
  async function pendingOrder() {
    const a = await tenant();
    const phone = `31155${nextTelegramId}`;
    const order = await service.submitOrder(pool, a.employee.staff, {
      customerName: "Lucia",
      customerPhone: phone,
      items: "1 torta",
      address: `Calle ${nextTelegramId}`,
      zoneId: a.zoneId,
      paymentMethod: "efectivo",
    });
    const code = await service.getConfirmationCode(pool, a.employee.staff, order.id);
    return { a, order, code, telegramId: nextTelegramId++ };
  }

  test("the customer links with the code, sees the confirm button and confirms", async () => {
    const { a, order, code, telegramId } = await pendingOrder();
    const h = botHarness(pool);
    await h.say(telegramId, `/confirm ${code}`);
    expect(h.last(telegramId)).toContain(`Tu pedido\n${order.items}`);
    expect(await rows("SELECT telegram_id::int AS telegram_id FROM customers WHERE id = $1", [order.customer_id])).toEqual([{ telegram_id: telegramId }]);
    await h.tap(telegramId, "Confirmar pedido");
    expect(h.last(telegramId)).toContain("confirmado");
    expect((await orderState(order.id)).confirmed_at).not.toBeNull();
    expect(a.businessId).toBeGreaterThan(0);
  });

  test("a malformed or unknown code is rejected and links nobody", async () => {
    const { a, order, telegramId } = await pendingOrder();
    const h = botHarness(pool);
    await h.say(telegramId, "/confirm xyz");
    expect(h.last(telegramId)).toContain("Código de pedido no válido");
    await h.say(telegramId, `/confirm ${a.businessId}-00000000`);
    expect(h.last(telegramId)).toContain("No se encontró");
    expect(await rows("SELECT telegram_id FROM customers WHERE id = $1", [order.customer_id])).toEqual([{ telegram_id: null }]);
    expect((await orderState(order.id)).confirmed_at).toBeNull();
  });

  test("/status is unavailable with the flag off and reports the state once enabled", async () => {
    const { a, order, code, telegramId } = await pendingOrder();
    const h = botHarness(pool);
    await h.say(telegramId, `/status ${code}`);
    expect(h.last(telegramId)).toContain("no tiene habilitada la consulta");
    await service.updateBusiness(pool, a.admin.staff, { customerStatusEnabled: true });
    await h.say(telegramId, `/status ${code}`);
    expect(h.last(telegramId)).toContain("Tu pedido está recibido");
  });

  test("a customer sending /start is not silently taken into business creation", async () => {
    const { telegramId } = await pendingOrder();
    const h = botHarness(pool);
    await h.say(telegramId, "/start");
    expect(h.last(telegramId)).toContain("/confirm");
    expect(await rows("SELECT count(*)::int AS n FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.telegram_id = $1", [telegramId])).toEqual([{ n: 0 }]);
  });
});

describe("reports flow", () => {
  test("the admin sees counts, filters by state and by date range", async () => {
    const a = await tenant();
    const admin = a.admin.telegramId;
    const h = botHarness(pool);
    await h.say(admin, "/reports");
    expect(h.last(admin)).toContain("Pedidos encontrados: 1");
    expect(h.last(admin)).toContain("- recibido: 1");
    await h.tap(admin, "entregado");
    expect(h.last(admin)).toContain("Pedidos encontrados: 0");
    await h.tap(admin, "Quitar filtros");
    expect(h.last(admin)).toContain("Pedidos encontrados: 1");
    await h.tap(admin, "Rango de fechas");
    await h.say(admin, "2020-01-01 2020-01-02");
    expect(h.last(admin)).toContain("Pedidos encontrados: 0");
  });

  test("an invalid range is explained and an employee is denied", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    await h.say(a.employee.telegramId, "/reports");
    expect(h.last(a.employee.telegramId)).toContain("Permiso denegado");
    expect(h.last(a.employee.telegramId)).not.toContain("Pedidos encontrados");
    await h.say(a.admin.telegramId, "/reports");
    await h.tap(a.admin.telegramId, "Rango de fechas");
    await h.say(a.admin.telegramId, "ayer hoy");
    expect(h.last(a.admin.telegramId)).toContain("Fecha no válida");
  });
});

describe("input recovery and help", () => {
  test("a command discards stale pending input and /cancel reports it", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    const admin = a.admin.telegramId;
    await h.say(admin, "/business");
    await h.tap(admin, "Nombre");
    await h.say(admin, "/neworder");
    await h.say(admin, "Pedro");
    expect(h.last(admin)).toContain("teléfono del cliente");
    await h.say(admin, "/cancel");
    expect(h.last(admin)).toContain("Pedido cancelado");
    await h.say(admin, "/cancel");
    expect(h.last(admin)).toContain("No hay nada que cancelar");
  });

  test("invalid text keeps the flow waiting for a retry", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    const admin = a.admin.telegramId;
    await h.say(admin, "/business");
    await h.tap(admin, "Hora límite");
    await h.say(admin, "99:99");
    expect(h.last(admin)).toContain("Inténtalo de nuevo");
    await h.say(admin, "18:30");
    expect(h.last(admin)).toContain("18:30");
  });

  test("/help is role aware and strangers get a pointer instead of a bare error", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    await h.say(a.driver.telegramId, "/help");
    expect(h.last(a.driver.telegramId)).toContain("/deliveries");
    expect(h.last(a.driver.telegramId)).not.toContain("/zones");
    await h.say(9_999_001, "/zones");
    expect(h.last(9_999_001)).toContain("/confirm");
    await h.say(9_999_001, "/confirm");
    expect(h.last(9_999_001)).toContain("código");
  });
});

describe("review fixes", () => {
  test("fee with thousands separator is read as thousands and /cancel after the fee keeps it", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    const admin = a.admin.telegramId;
    await h.say(admin, "/zones");
    await h.tap(admin, "Tarifa Centro");
    await h.say(admin, "$30.000");
    await h.say(admin, "/cancel");
    expect(h.last(admin)).toContain("tarifa quedó guardada");
    const fee = await rows("SELECT r.fee::int AS fee FROM zones z JOIN rate_rules r ON r.zone_id = z.id WHERE z.id = $1", [a.zoneId]);
    expect(fee).toEqual([{ fee: 30000 }]);
  });

  test("a missing order does not re-arm the novelty prompt", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    const driver = a.driver.telegramId;
    await h.press(driver, "driver:note:999999");
    await h.say(driver, "se rompió");
    expect(h.last(driver)).not.toContain("Inténtalo de nuevo");
    await h.say(driver, "otra vez");
    expect(h.to(driver).filter((m) => m.text.includes("No se encontró")).length).toBe(1);
  });
});

describe("guidance copy", () => {
  test("the order form shows progress and a role mismatch points to /help", async () => {
    const a = await tenant();
    const h = botHarness(pool);
    await h.say(a.employee.telegramId, "/neworder");
    expect(h.last(a.employee.telegramId)).toContain("Paso 1 de 7");
    await h.say(a.employee.telegramId, "/zones");
    expect(h.last(a.employee.telegramId)).toContain("Usa /help");
  });
});
