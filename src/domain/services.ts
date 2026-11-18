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
  type Role,
  type StaffActor,
} from "../shared/auth";
import * as repo from "./repositories";
import type { BusinessChanges, NewOrder, OrderState } from "./repositories";

const text = z.string().trim().min(1).max(200);
const newBusinessSchema = z.object({ name: text, address: text, contact: text });
const businessChangesSchema = z.object({
  name: text.optional(),
  address: text.optional(),
  phone: text.optional(),
  hours: z.record(z.string(), z.unknown()).optional(),
  orderCutoffTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM").optional(),
  customerStatusEnabled: z.boolean().optional(),
});

/** Creates a business and its first admin membership for the Telegram user, in one transaction. */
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
    if (!business) throw new NotFoundError("Business");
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
    if (!business) throw new NotFoundError("Business");
    return business;
  });
}

export async function createZone(pool: Pool, actor: Actor, name: string) {
  const staff = requireStaff(actor, "configure");
  return withBusiness(pool, staff.businessId, (tx) => repo.createZone(tx, staff.businessId, name));
}

export async function createRateRule(pool: Pool, actor: Actor, zoneId: number, fee: number, conditions?: string) {
  const staff = requireStaff(actor, "configure");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const rule = await repo.createRateRule(tx, staff.businessId, zoneId, fee, conditions);
    if (!rule) throw new NotFoundError("Zone");
    return rule;
  });
}

export async function addMember(pool: Pool, actor: Actor, telegramId: number, role: Role) {
  const staff = requireStaff(actor, "configure");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const membership = await repo.addMembership(tx, staff.businessId, telegramId, role);
    if (!membership) throw new NotFoundError("User");
    if (role === "driver") await repo.createDriver(tx, staff.businessId, membership.id);
    return membership;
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
  return withBusiness(pool, staff.businessId, async (tx) => {
    const created = await repo.createOrder(tx, staff.businessId, { ...order, createdBy: staff.userId });
    if (!created) throw new NotFoundError("Customer or zone");
    await repo.insertOrderEvent(tx, staff.businessId, created.id, staff.userId, null, created.state);
    return created;
  });
}

export async function assignOrder(pool: Pool, actor: Actor, orderId: number, driverId: number) {
  const staff = requireStaff(actor, "assign_order");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const order = await repo.getOrder(tx, staff.businessId, orderId);
    if (!order) throw new NotFoundError("Order");
    const assigned = await repo.assignDriver(tx, staff.businessId, orderId, driverId);
    if (!assigned) throw new NotFoundError("Driver");
    await repo.insertOrderEvent(tx, staff.businessId, orderId, staff.userId, order.state, assigned.state);
    return assigned;
  });
}

export async function changeOrderState(pool: Pool, actor: Actor, orderId: number, state: OrderState) {
  const staff = requireStaff(actor, "change_order_state");
  return withBusiness(pool, staff.businessId, async (tx) => {
    const order = await repo.getOrder(tx, staff.businessId, orderId);
    if (!order) throw new NotFoundError("Order");
    if (staff.role === "driver") {
      const driverId = await ownDriverId(tx, staff);
      if (driverId === null || order.driver_id !== driverId) {
        throw new PermissionDeniedError("change_order_state");
      }
    }
    const updated = await repo.setOrderState(tx, staff.businessId, orderId, state);
    if (!updated) throw new NotFoundError("Order");
    await repo.insertOrderEvent(tx, staff.businessId, orderId, staff.userId, order.state, state);
    return updated;
  });
}

export async function confirmOrder(pool: Pool, actor: Actor, orderId: number) {
  const customer = requireCustomer(actor, "confirm_order");
  return withBusiness(pool, customer.businessId, async (tx) => {
    const confirmed = await repo.confirmOrder(tx, customer.businessId, orderId, customer.customerId);
    if (!confirmed) throw new NotFoundError("Order");
    return confirmed;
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
    if (!visible) throw new NotFoundError("Order");
    return order;
  });
}
