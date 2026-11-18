import type { Pool } from "pg";
import { createPool } from "../src/db";
import * as service from "../src/domain/services";
import { NotFoundError, type StaffActor } from "../src/shared/auth";

type Membership = Awaited<ReturnType<typeof service.addMember>>;

class DemoFailure extends Error {}

let stepNumber = 0;

function step(name: string, result: string, state: string): void {
  stepNumber += 1;
  console.log(`[${String(stepNumber).padStart(2, "0")}] ${name} | ${result} | estado: ${state}`);
}

function expectThat(condition: boolean, message: string): void {
  if (!condition) throw new DemoFailure(message);
}

function toStaff(membership: Membership): StaffActor {
  return {
    kind: "staff",
    userId: membership.user_id,
    membershipId: membership.id,
    businessId: membership.business_id,
    role: membership.role,
  };
}

async function isolatedFrom<T>(operation: Promise<T>): Promise<boolean> {
  try {
    await operation;
    return false;
  } catch (error) {
    if (error instanceof NotFoundError) return true;
    throw error;
  }
}

async function connect(): Promise<Pool> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("Error: la variable DATABASE_URL no está definida. Indica la conexión a PostgreSQL y vuelve a ejecutar la demostración.");
    process.exit(1);
  }
  const pool = createPool(url);
  try {
    await pool.query("SELECT 1");
  } catch (error) {
    const reason = error instanceof Error && error.message ? error.message : (error as { code?: string }).code ?? "sin detalle";
    console.error(`Error: no se pudo conectar a la base de datos en DATABASE_URL (${reason}). Verifica que PostgreSQL esté en ejecución y que la URL sea correcta.`);
    await pool.end().catch(() => undefined);
    process.exit(1);
  }
  return pool;
}

async function setupBusiness(pool: Pool, base: number, name: string, offset: number) {
  const { business, membership } = await service.createBusiness(pool, base + offset, {
    name,
    address: "Calle 20 # 10-15, Manizales",
    contact: "3100000000",
  });
  const admin = toStaff(membership);
  step(`Negocio ${name}`, `registrado con administrador (telegram ${base + offset})`, `negocio #${business.id} activo`);

  const createdZone = await service.createZone(pool, admin, "Centro");
  expectThat(createdZone !== null, `No se pudo crear la zona de ${name}`);
  const zone = createdZone!;
  const rule = await service.setZoneFee(pool, admin, zone.id, 3000, "Tarifa base del centro");
  step(`Zona y tarifa de ${name}`, `zona "${zone.name}" con tarifa ${Number(rule.fee)}`, "zona activa con cobertura");

  const employee = toStaff(await service.addMember(pool, admin, base + offset + 1, "employee"));
  const driverMembership = toStaff(await service.addMember(pool, admin, base + offset + 2, "driver"));
  const driver = (await service.listDrivers(pool, admin)).find((candidate) => candidate.telegram_id === base + offset + 2);
  expectThat(driver !== undefined, `No se encontró el domiciliario de ${name}`);
  step(`Equipo de ${name}`, "empleado y domiciliario agregados", "1 empleado, 1 domiciliario activo");

  return { business, admin, employee, driverActor: driverMembership, driverId: driver!.id, driverTelegramId: base + offset + 2, zoneId: zone.id };
}

async function main(): Promise<void> {
  const pool = await connect();
  try {
    const base = Date.now() * 100;
    const a = await setupBusiness(pool, base, "Pizzería Centro", 0);
    const b = await setupBusiness(pool, base, "Panadería Norte", 10);

    const business = await service.updateBusiness(pool, a.admin, { customerStatusEnabled: true });
    step("Configuración de Pizzería Centro", "consulta de estado para clientes habilitada", `customer_status_enabled=${business.customer_status_enabled}`);

    const form = {
      customerName: "Diana",
      customerPhone: "3001234567",
      items: "3 empanadas",
      address: "Carrera 10 # 5-20",
      zoneId: a.zoneId,
      paymentMethod: "cash",
    };
    const order = await service.submitOrder(pool, a.employee, form);
    expectThat(order.state === "received" && Number(order.fee) === 3000, "El pedido no quedó recibido con la tarifa esperada");
    step("Registro de pedido", `pedido #${order.id} de ${form.customerName} con tarifa ${Number(order.fee)}`, order.state);

    const duplicate = await service.submitOrder(pool, a.employee, form).then(() => null, (error: unknown) => error);
    expectThat(duplicate instanceof Error, "El pedido duplicado no fue rechazado");
    step("Pedido duplicado", `rechazado: ${(duplicate as Error).message}`, "sin cambios, 1 pedido");

    const inPreparation = await service.advanceOrder(pool, a.employee, order.id);
    const ready = await service.advanceOrder(pool, a.employee, order.id);
    step("Preparación", `${inPreparation.state} y luego ${ready.state}`, ready.state);

    const notices: Array<{ telegramId: number; message: string }> = [];
    const assigned = await service.dispatchOrder(pool, a.employee, order.id, a.driverId, true, async (telegramId, message) => {
      notices.push({ telegramId, message });
    });
    expectThat(assigned.state === "assigned" && notices.length === 1 && notices[0]!.telegramId === a.driverTelegramId, "El despacho no asignó ni notificó al domiciliario");
    step("Despacho", `asignado al domiciliario #${a.driverId}; aviso: "${notices[0]!.message}"`, assigned.state);

    const visibleToDriver = (await service.listOrders(pool, a.driverActor)).map((candidate) => candidate.id);
    expectThat(visibleToDriver.includes(order.id), "El domiciliario no ve su pedido");
    await service.updateDeliveryState(pool, a.driverActor, order.id, "on_the_way");
    const delivered = await service.updateDeliveryState(pool, a.driverActor, order.id, "delivered");
    expectThat(delivered.state === "delivered", "El pedido no quedó entregado");
    step("Entrega por el domiciliario", "en camino y luego entregado", delivered.state);

    const code = await service.getConfirmationCode(pool, a.employee, order.id);
    const { actor: customer } = await service.linkCustomer(pool, base + 90, code);
    const status = await service.getOrderStatus(pool, customer, order.id);
    expectThat(status.available && status.state === "delivered", "El cliente no ve el estado entregado");
    const confirmed = await service.confirmOrder(pool, customer, order.id);
    expectThat(confirmed.confirmed_at !== null, "El pedido no quedó confirmado");
    step("Confirmación del cliente", `cliente vinculado con código ${code} y recepción confirmada`, `${confirmed.state}, confirmado`);

    const report = await service.reportOrders(pool, a.admin, { state: "delivered" });
    expectThat(report.orders.length === 1 && report.orders[0]!.id === order.id, "El reporte no coincide con el pedido entregado");
    const perState = report.byState.map((row) => `${row.state}=${row.count}`).join(", ");
    const perDriver = report.byDriver.map((row) => `domiciliario #${row.driver_id}=${row.count}`).join(", ");
    step("Reporte de Pizzería Centro", `${report.orders.length} pedido(s); por estado: ${perState}; por domiciliario: ${perDriver}`, "reporte coherente con el flujo");

    const otherReport = await service.reportOrders(pool, b.admin, {});
    const otherOrders = await service.listOrders(pool, b.employee);
    expectThat(otherReport.orders.length === 0 && otherOrders.length === 0, "El negocio B puede ver pedidos del negocio A");
    expectThat(await isolatedFrom(service.getOrder(pool, b.admin, order.id)), "El negocio B pudo leer un pedido del negocio A");
    step("Aislamiento entre negocios", `Panadería Norte no ve el pedido #${order.id} de Pizzería Centro`, "0 pedidos visibles para el negocio B");

    console.log("Demostración completada: todos los pasos terminaron en el estado esperado.");
  } finally {
    await pool.end();
  }
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Error en la demostración (paso ${stepNumber + 1}): ${message}`);
  process.exit(1);
}
