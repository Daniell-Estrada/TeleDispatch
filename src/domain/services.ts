import type { Pool } from "pg";
import { z } from "zod";
import { withBusiness, withTelegramId, type Tx } from "../db/tenant";
import {
  AlreadyRegisteredError,
  assertCan,
  NotFoundError,
  PermissionDeniedError,
  requireCustomer,
  requireStaff,
  type Actor,
  type CustomerActor,
  type Role,
  type StaffActor,
  ValidationError,
} from "../shared/auth";
import { canTransition } from "./order-state";
import * as repo from "./repositories";
import type { BusinessChanges, NewOrder, OrderState } from "./repositories";

const text = z.string().trim().min(1, "El texto no puede estar vacío").max(200, "El texto no puede superar 200 caracteres");
const newBusinessSchema = z.object({ name: text, address: text, contact: text });
const businessChangesSchema = z.object({
  name: text.optional(),
  address: text.optional(),
  phone: text.optional(),
  hours: z.record(z.string(), z.unknown()).optional(),
  orderCutoffTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Usa el formato HH:MM").optional(),
  customerStatusEnabled: z.boolean().optional(),
});

const telegramIdSchema = z
  .number("El id de Telegram debe ser numérico")
  .int("El id de Telegram debe ser un número entero")
  .positive("El id de Telegram debe ser positivo");

const fee = z.number("La tarifa debe ser un número").min(0, "La tarifa no puede ser negativa");
const conditionsText = text.optional();
const orderFormSchema = z.object({
  customerName: text,
  customerPhone: text,
  items: text,
  address: text,
  zoneId: z.number().int().positive(),
  notes: text.optional(),
  paymentMethod: text,
});

const CONFIRMATION_CODE = /^(\d{1,9})-([0-9a-f]{8})$/;

const UNIQUE_VIOLATION = "23505";

const DUPLICATE_ORDER_INDEX = "orders_no_duplicate_per_minute";

async function noDuplicateOrder<T>(operation: Promise<T>): Promise<T> {
  try {
    return await operation;
  } catch (error) {
    const { code, constraint } = error as { code?: string; constraint?: string };
    if (code === UNIQUE_VIOLATION && constraint === DUPLICATE_ORDER_INDEX) {
      throw new ValidationError("Ya existe un pedido igual registrado hace un momento para este cliente y dirección");
    }
    throw error;
  }
}

async function zoneFee(tx: Tx, businessId: number, zoneId: number): Promise<{ covered: true; fee: number } | { covered: false }> {
  const coverage = await repo.getZoneCoverage(tx, businessId, zoneId);
  if (!coverage) throw new NotFoundError("la zona");
  return coverage.active && coverage.fee !== null ? { covered: true, fee: Number(coverage.fee) } : { covered: false };
}

async function insertOrder(tx: Tx, staff: StaffActor, order: Omit<NewOrder, "createdBy">) {
  const created = await repo.createOrder(tx, staff.businessId, { ...order, createdBy: staff.userId });
  if (!created) throw new NotFoundError("el cliente o la zona");
  await repo.insertOrderEvent(tx, staff.businessId, created.id, staff.userId, null, created.state);
  return created;
}

export type DriverNotifier = (telegramId: number, message: string) => Promise<void>;

const ADVANCE_STEPS: Partial<Record<OrderState, OrderState>> = {
  received: "in_preparation",
  in_preparation: "ready_for_pickup",
};

function assertTransition(from: OrderState, to: OrderState): void {
  if (!canTransition(from, to)) throw new ValidationError("Cambio de estado no permitido para este pedido");
}

async function moveOrder(tx: Tx, staff: StaffActor, order: repo.OrderRow, state: OrderState) {
  assertTransition(order.state, state);
  if (state === "assigned") throw new ValidationError("Para asignar un domiciliario usa la asignación del pedido");
  const updated = await repo.setOrderState(tx, staff.businessId, order.id, order.state, state);
  if (!updated) throw new ValidationError("Cambio de estado no permitido para este pedido");
  await repo.insertOrderEvent(tx, staff.businessId, order.id, staff.userId, order.state, state);
  return updated;
}

async function assertActiveDriver(tx: Tx, businessId: number, driverId: number): Promise<void> {
  const driver = await repo.getDriver(tx, businessId, driverId);
  if (!driver) throw new NotFoundError("el domiciliario");
  if (!driver.active) throw new ValidationError("El domiciliario no está activo");
}

async function uniqueZoneName<T>(operation: Promise<T>): Promise<T> {
  try {
    return await operation;
  } catch (error) {
    if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
      throw new ValidationError("Ya existe una zona con ese nombre");
    }
    throw error;
  }
}

async function singleBusinessDriver<T>(operation: Promise<T>): Promise<T> {
  try {
    return await operation;
  } catch (error) {
    const { code, constraint } = error as { code?: string; constraint?: string };
    if (code === UNIQUE_VIOLATION && constraint === "memberships_driver_single_business") {
      throw new ValidationError("Un domiciliario no puede pertenecer a más de un negocio");
    }
    if (code === UNIQUE_VIOLATION && constraint === "memberships_user_business_key") {
      throw new ValidationError("Este usuario de Telegram ya está vinculado a este negocio");
    }
    throw error;
  }
}

export async function createBusiness(
  pool: Pool,
  telegramId: number,
  input: { name: string; address: string; contact: string },
) {
  const data = newBusinessSchema.parse(input);
  return withTelegramId(pool, telegramId, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock($1)", [telegramId]);
    if ((await repo.countMembershipsByTelegram(tx, telegramId)) > 0) throw new AlreadyRegisteredError();
    const business = await repo.createBusiness(tx, { name: data.name, address: data.address, phone: data.contact });
    const membership = await repo.addMembership(tx, business.id, telegramId, "admin");
    return { business, membership: membership! };
  });
}

export async function getBusiness(pool: Pool, actor: Actor) {
  const staff = requireStaff(actor, "configure");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const business = await repo.getBusiness(tx, staff.businessId);
    if (!business) throw new NotFoundError("el negocio");
    return business;
  });
}

async function ownDriverId(tx: Tx, actor: StaffActor): Promise<number | null> {
  const driver = await repo.getDriverByMembership(tx, actor.businessId, actor.membershipId);
  return driver?.id ?? null;
}

export async function updateBusiness(pool: Pool, actor: Actor, changes: BusinessChanges) {
  const staff = requireStaff(actor, "configure");
  const data = businessChangesSchema.parse(changes);
  return withBusiness(pool, staff.businessId, async (tx) => {
    const business = await repo.updateBusiness(tx, staff.businessId, data);
    if (!business) throw new NotFoundError("el negocio");
    return business;
  });
}

export async function createZone(pool: Pool, actor: Actor, name: string) {
  const staff = requireStaff(actor, "configure");
  const zoneName = text.parse(name);
  return uniqueZoneName(withBusiness(pool, staff.businessId, (tx) => repo.createZone(tx, staff.businessId, zoneName)));
}

export async function renameZone(pool: Pool, actor: Actor, zoneId: number, name: string) {
  const staff = requireStaff(actor, "configure");
  const zoneName = text.parse(name);
  return uniqueZoneName(
    withBusiness(pool, staff.businessId, async (tx) => {
      const zone = await repo.renameZone(tx, staff.businessId, zoneId, zoneName);
      if (!zone) throw new NotFoundError("la zona");
      return zone;
    }),
  );
}

export async function setZoneActive(pool: Pool, actor: Actor, zoneId: number, active: boolean) {
  const staff = requireStaff(actor, "configure");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const zone = await repo.setZoneActive(tx, staff.businessId, zoneId, active);
    if (!zone) throw new NotFoundError("la zona");
    return zone;
  });
}

export async function listZones(pool: Pool, actor: Actor) {
  const staff = requireStaff(actor, "configure");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const zones = await repo.listZones(tx, staff.businessId);
    const rules = new Map((await repo.listRateRules(tx, staff.businessId)).map((rule) => [rule.zone_id, rule]));
    return zones.map((zone) => {
      const rule = rules.get(zone.id);
      return { ...zone, fee: rule ? Number(rule.fee) : null, conditions: rule?.conditions ?? null };
    });
  });
}

export async function setZoneFee(pool: Pool, actor: Actor, zoneId: number, zoneFee: number, conditions?: string) {
  const staff = requireStaff(actor, "configure");
  const amount = fee.parse(zoneFee);
  const note = conditionsText.parse(conditions);
  return withBusiness(pool, staff.businessId, async (tx) => {
    const rule =
      (await repo.updateRateRule(tx, staff.businessId, zoneId, amount, note)) ??
      (await repo.createRateRule(tx, staff.businessId, zoneId, amount, note));
    if (!rule) throw new NotFoundError("la zona");
    return rule;
  });
}

export async function getZoneFee(
  pool: Pool,
  actor: Actor,
  zoneId: number,
): Promise<{ covered: true; fee: number } | { covered: false }> {
  const staff = requireStaff(actor, "register_order");
  return withBusiness(pool, staff.businessId, (tx) => zoneFee(tx, staff.businessId, zoneId));
}

export async function listActiveZones(pool: Pool, actor: Actor) {
  const staff = requireStaff(actor, "register_order");
  return withBusiness(pool, staff.businessId, async (tx) =>
    (await repo.listZones(tx, staff.businessId)).filter((zone) => zone.active),
  );
}

export async function addMember(pool: Pool, actor: Actor, telegramId: number, role: Role) {
  const staff = requireStaff(actor, "configure");
  const id = telegramIdSchema.parse(telegramId);
  return singleBusinessDriver(
    withBusiness(pool, staff.businessId, async (tx) => {
      const membership = await repo.addMembership(tx, staff.businessId, id, role);
      if (!membership) throw new NotFoundError("el usuario");
      if (role === "driver") await repo.createDriver(tx, staff.businessId, membership.id);
      return membership;
    }),
  );
}

export async function listDrivers(pool: Pool, actor: Actor) {
  const staff = requireStaff(actor, "configure");
  return withBusiness(pool, staff.businessId, (tx) => repo.listDrivers(tx, staff.businessId));
}

export async function setDriverActive(pool: Pool, actor: Actor, driverId: number, active: boolean) {
  const staff = requireStaff(actor, "configure");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const driver = await repo.setDriverActive(tx, staff.businessId, driverId, active);
    if (!driver) throw new NotFoundError("el domiciliario");
    return driver;
  });
}

export async function registerCustomer(pool: Pool, actor: Actor, telegramId: number, name: string, phone?: string) {
  const staff = requireStaff(actor, "register_order");
  return withBusiness(pool, staff.businessId, (tx) =>
    repo.createCustomer(tx, staff.businessId, telegramId, name, phone),
  );
}

export async function registerOrder(pool: Pool, actor: Actor, order: Omit<NewOrder, "createdBy">) {
  const staff = requireStaff(actor, "register_order");
  return withBusiness(pool, staff.businessId, (tx) => insertOrder(tx, staff, order));
}

export async function submitOrder(pool: Pool, actor: Actor, form: z.input<typeof orderFormSchema>) {
  const staff = requireStaff(actor, "register_order");
  const data = orderFormSchema.parse(form);
  return noDuplicateOrder(
    withBusiness(pool, staff.businessId, async (tx) => {
      const coverage = await zoneFee(tx, staff.businessId, data.zoneId);
      if (!coverage.covered) throw new ValidationError("Esta zona no tiene cobertura");
      const customer =
        (await repo.findCustomerByPhone(tx, staff.businessId, data.customerPhone)) ??
        (await repo.createCustomer(tx, staff.businessId, null, data.customerName, data.customerPhone))!;
      return insertOrder(tx, staff, {
        customerId: customer.id,
        zoneId: data.zoneId,
        items: data.items,
        address: data.address,
        notes: data.notes,
        paymentMethod: data.paymentMethod,
        fee: coverage.fee,
      });
    }),
  );
}

export async function assignOrder(pool: Pool, actor: Actor, orderId: number, driverId: number) {
  const staff = requireStaff(actor, "assign_order");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const order = await repo.getOrder(tx, staff.businessId, orderId);
    if (!order) throw new NotFoundError("el pedido");
    assertTransition(order.state, "assigned");
    await assertActiveDriver(tx, staff.businessId, driverId);
    const assigned = await repo.assignDriver(tx, staff.businessId, orderId, driverId);
    if (!assigned) throw new NotFoundError("el domiciliario");
    await repo.insertOrderEvent(tx, staff.businessId, orderId, staff.userId, order.state, assigned.state);
    return assigned;
  });
}

export async function changeOrderState(pool: Pool, actor: Actor, orderId: number, state: OrderState) {
  const staff = requireStaff(actor, "change_order_state");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const order = await repo.getOrder(tx, staff.businessId, orderId);
    if (!order) throw new NotFoundError("el pedido");
    if (staff.role === "driver") {
      const driverId = await ownDriverId(tx, staff);
      if (driverId === null || order.driver_id !== driverId) {
        throw new PermissionDeniedError("change_order_state");
      }
    }
    return moveOrder(tx, staff, order, state);
  });
}

export async function updateDeliveryState(pool: Pool, actor: Actor, orderId: number, state: "on_the_way" | "delivered") {
  await getOrder(pool, actor, orderId);
  return changeOrderState(pool, actor, orderId, state);
}

export async function reportNovelty(pool: Pool, actor: Actor, orderId: number, note: string) {
  const staff = requireStaff(actor, "change_order_state");
  const novelty = text.parse(note);
  await getOrder(pool, staff, orderId);
  return withBusiness(pool, staff.businessId, async (tx) => {
    const event = await repo.insertOrderNote(tx, staff.businessId, orderId, staff.userId, novelty);
    if (!event) throw new NotFoundError("el pedido");
    return event;
  });
}

export async function advanceOrder(pool: Pool, actor: Actor, orderId: number) {
  const staff = requireStaff(actor, "assign_order");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const order = await repo.getOrder(tx, staff.businessId, orderId);
    if (!order) throw new NotFoundError("el pedido");
    const next = ADVANCE_STEPS[order.state];
    if (!next) throw new ValidationError("Este pedido no se puede avanzar");
    return moveOrder(tx, staff, order, next);
  });
}

export async function cancelOrder(pool: Pool, actor: Actor, orderId: number, confirmed: boolean) {
  const staff = requireStaff(actor, "assign_order");
  if (!confirmed) throw new ValidationError("Debes confirmar la cancelación del pedido");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const order = await repo.getOrder(tx, staff.businessId, orderId);
    if (!order) throw new NotFoundError("el pedido");
    return moveOrder(tx, staff, order, "cancelled");
  });
}

export async function reassignOrder(pool: Pool, actor: Actor, orderId: number, driverId: number) {
  const staff = requireStaff(actor, "assign_order");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const order = await repo.getOrder(tx, staff.businessId, orderId);
    if (!order) throw new NotFoundError("el pedido");
    await assertActiveDriver(tx, staff.businessId, driverId);
    const reassigned = await repo.reassignDriver(tx, staff.businessId, orderId, driverId);
    if (!reassigned) throw new ValidationError("Solo se puede reasignar un pedido asignado");
    await repo.insertOrderEvent(tx, staff.businessId, orderId, staff.userId, order.state, reassigned.state);
    return reassigned;
  });
}

export async function dispatchOrder(
  pool: Pool,
  actor: Actor,
  orderId: number,
  driverId: number,
  confirmed: boolean,
  notify: DriverNotifier,
) {
  const staff = requireStaff(actor, "assign_order");
  if (!confirmed) throw new ValidationError("Debes confirmar la asignación del pedido");
  const current = await getOrder(pool, staff, orderId);
  const order =
    current.state === "assigned"
      ? await reassignOrder(pool, staff, orderId, driverId)
      : await assignOrder(pool, staff, orderId, driverId);
  const driver = await withBusiness(pool, staff.businessId, async (tx) =>
    (await repo.listDrivers(tx, staff.businessId)).find((candidate) => candidate.id === driverId),
  );
  await notify(driver!.telegram_id, `Se te asignó un pedido: ${order.items}. Dirección: ${order.address}.`);
  return order;
}

export async function listDispatch(pool: Pool, actor: Actor) {
  const staff = requireStaff(actor, "assign_order");
  return withBusiness(pool, staff.businessId, async (tx) => ({
    orders: (await repo.listOrders(tx, staff.businessId)).filter(
      (order) => order.state !== "delivered" && order.state !== "cancelled",
    ),
    drivers: await repo.listActiveDriverLoads(tx, staff.businessId),
  }));
}

export async function confirmOrder(pool: Pool, actor: Actor, orderId: number) {
  const customer = requireCustomer(actor, "confirm_order");
  return withBusiness(pool, customer.businessId, async (tx) => {
    const confirmed = await repo.confirmOrder(tx, customer.businessId, orderId, customer.customerId);
    if (confirmed) {
      await repo.insertConfirmationEvent(tx, customer.businessId, orderId);
      return confirmed;
    }
    const order = await repo.getOrder(tx, customer.businessId, orderId);
    if (!order || order.customer_id !== customer.customerId) throw new NotFoundError("el pedido");
    if (order.confirmed_at === null) throw new ValidationError("Este pedido está cancelado y no se puede confirmar");
    return order;
  });
}

export async function getConfirmationCode(pool: Pool, actor: Actor, orderId: number) {
  const staff = requireStaff(actor, "register_order");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const code = await repo.getConfirmationCode(tx, staff.businessId, orderId);
    if (code === null) throw new NotFoundError("el pedido");
    return `${staff.businessId}-${code}`;
  });
}

export async function linkCustomer(
  pool: Pool,
  telegramId: number,
  code: string,
): Promise<{ actor: CustomerActor; orderId: number }> {
  const match = CONFIRMATION_CODE.exec(code.trim().toLowerCase());
  if (!match) throw new ValidationError("Código de pedido no válido");
  const businessId = Number(match[1]);
  return withBusiness(pool, businessId, async (tx) => {
    const order = await repo.findOrderByCode(tx, businessId, match[2]!);
    if (!order) throw new NotFoundError("el pedido");
    const { rows: [usedElsewhere] } = await tx.query(
      "SELECT telegram_id_used_elsewhere($1::bigint, $2::int) AS result",
      [telegramId, businessId],
    );
    if (usedElsewhere && usedElsewhere.result) {
      throw new ValidationError("Esta cuenta de Telegram ya está vinculada a otro negocio");
    }
    const existing = await repo.findCustomerByTelegram(tx, businessId, telegramId);
    if (existing && existing.id !== order.customer_id) {
      throw new ValidationError("Esta cuenta de Telegram ya está vinculada a otro cliente de este negocio");
    }
    const linked = await repo.linkCustomerTelegram(tx, businessId, order.customer_id, telegramId);
    if (!linked) throw new ValidationError("Este pedido ya está vinculado a otra cuenta de Telegram");
    return { actor: { kind: "customer", customerId: linked.id, businessId }, orderId: order.id };
  });
}

export async function getCustomerNotice(pool: Pool, actor: Actor, orderId: number) {
  assertCan(actor, "read_orders");
  return withBusiness(pool, actor.businessId, async (tx) => {
    const order = await repo.getOrder(tx, actor.businessId, orderId);
    if (!order) throw new NotFoundError("el pedido");
    const [business, customer] = await Promise.all([
      repo.getBusiness(tx, actor.businessId),
      repo.getCustomer(tx, actor.businessId, order.customer_id),
    ]);
    return {
      enabled: business?.customer_status_enabled ?? false,
      telegramId: customer?.telegram_id ?? null,
      items: order.items,
    };
  });
}

export async function getOrderStatus(
  pool: Pool,
  actor: Actor,
  orderId: number,
): Promise<{ available: false } | { available: true; orderId: number; state: OrderState; confirmedAt: Date | null }> {
  const customer = requireCustomer(actor, "read_orders");
  return withBusiness(pool, customer.businessId, async (tx) => {
    const order = await repo.getOrder(tx, customer.businessId, orderId);
    if (!order || order.customer_id !== customer.customerId) throw new NotFoundError("el pedido");
    const business = await repo.getBusiness(tx, customer.businessId);
    if (!business!.customer_status_enabled) return { available: false };
    return { available: true, orderId: order.id, state: order.state, confirmedAt: order.confirmed_at };
  });
}

async function readScope(tx: Tx, actor: Actor): Promise<{ customerId?: number; driverId?: number } | "none"> {
  if (actor.kind === "customer") return { customerId: actor.customerId };
  if (actor.role !== "driver") return {};
  const driverId = await ownDriverId(tx, actor);
  return driverId === null ? "none" : { driverId };
}

export async function listOrders(pool: Pool, actor: Actor) {
  assertCan(actor, "read_orders");
  return withBusiness(pool, actor.businessId, async (tx) => {
    const scope = await readScope(tx, actor);
    return scope === "none" ? [] : repo.listOrders(tx, actor.businessId, scope);
  });
}

export async function getOrder(pool: Pool, actor: Actor, orderId: number) {
  assertCan(actor, "read_orders");
  return withBusiness(pool, actor.businessId, async (tx) => {
    const scope = await readScope(tx, actor);
    const order = await repo.getOrder(tx, actor.businessId, orderId);
    const visible =
      order !== null &&
      scope !== "none" &&
      (scope.customerId === undefined || order.customer_id === scope.customerId) &&
      (scope.driverId === undefined || order.driver_id === scope.driverId);
    if (!visible) throw new NotFoundError("el pedido");
    return actor.kind === "customer" ? { ...order, notes: null } : order;
  });
}

export async function reportOrders(pool: Pool, actor: Actor, filter: repo.OrderReportFilter) {
  const staff = requireStaff(actor, "configure");
  return withBusiness(pool, staff.businessId, async (tx) => ({
    orders: await repo.listReportOrders(tx, staff.businessId, filter),
    byState: await repo.countOrdersByState(tx, staff.businessId, filter),
    byDriver: await repo.countOrdersByDriver(tx, staff.businessId, filter),
  }));
}
