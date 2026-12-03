import type { Api } from "grammy";
import type { Pool } from "pg";
import { z } from "zod";
import { formatHours, parseHours } from "../bot/hours";
import { notifyCustomer } from "../bot/notify";
import { parseRange } from "../bot/reports";
import { resolveStaffActor } from "../domain/auth";
import type { BusinessChanges, BusinessRow, OrderReportFilter, OrderState } from "../domain/repositories";
import * as service from "../domain/services";
import type { CodeAttempt } from "../shared/attempts";
import { NotAMemberError } from "../shared/auth";
import type { WebAppUser } from "./init-data";

export interface ApiDeps {
  pool: Pool;
  api: Api;
  attempts: CodeAttempt;
  botUsername: string;
}

type Route = (deps: ApiDeps, user: WebAppUser, body: unknown) => Promise<unknown>;

const STATES = ["received", "in_preparation", "ready_for_pickup", "assigned", "on_the_way", "delivered", "cancelled"] as const;
const id = z.number().int().positive();
const orderRef = z.object({ orderId: id });
const codeBody = z.object({ code: z.string().trim().min(1, "Escribe el código de tu pedido") });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida, usa el formato AAAA-MM-DD");

const schemas = {
  createBusiness: z.object({ name: z.string(), address: z.string(), contact: z.string() }),
  updateBusiness: z.object({
    name: z.string().optional(),
    address: z.string().optional(),
    phone: z.string().optional(),
    hours: z.string().optional(),
    orderCutoffTime: z.string().optional(),
    customerStatusEnabled: z.boolean().optional(),
  }),
  createZone: z.object({ name: z.string(), fee: z.number().optional() }),
  renameZone: z.object({ zoneId: id, name: z.string() }),
  zoneActive: z.object({ zoneId: id, active: z.boolean() }),
  zoneFee: z.object({ zoneId: id, fee: z.number(), conditions: z.string().trim().optional() }),
  addMember: z.object({ telegramId: z.number(), role: z.enum(["employee", "driver"]) }),
  driverActive: z.object({ driverId: id, active: z.boolean() }),
  createOrder: z.object({
    customerName: z.string(),
    customerPhone: z.string(),
    items: z.string(),
    address: z.string(),
    zoneId: id,
    notes: z.string().trim().optional(),
    paymentMethod: z.string(),
  }),
  cancel: z.object({ orderId: id, confirmed: z.boolean() }),
  assign: z.object({ orderId: id, driverId: id, confirmed: z.boolean() }),
  deliveryState: z.object({ orderId: id, state: z.enum(["on_the_way", "delivered"]) }),
  note: z.object({ orderId: id, note: z.string() }),
  report: z.object({
    from: day.optional(),
    to: day.optional(),
    state: z.enum(STATES).optional(),
    driverId: id.optional(),
    zoneId: id.optional(),
  }),
};

const staffOf = ({ pool }: ApiDeps, user: WebAppUser) => resolveStaffActor(pool, user.id);

const businessView = (business: BusinessRow) => ({
  name: business.name,
  address: business.address,
  phone: business.phone,
  hours: formatHours(business.hours),
  orderCutoffTime: business.parameters.order_cutoff_time ?? null,
  customerStatusEnabled: business.customer_status_enabled,
});

async function zonesWithFee(deps: ApiDeps, user: WebAppUser) {
  return service.listZones(deps.pool, await staffOf(deps, user));
}

async function dispatchBoard(deps: ApiDeps, user: WebAppUser) {
  return service.listDispatch(deps.pool, await staffOf(deps, user));
}

async function deliveries(deps: ApiDeps, user: WebAppUser) {
  const orders = await service.listOrders(deps.pool, await staffOf(deps, user));
  return orders.filter((order) => order.state === "assigned" || order.state === "on_the_way");
}

async function linked(deps: ApiDeps, user: WebAppUser, body: unknown) {
  const { code } = codeBody.parse(body);
  return deps.attempts(user.id, () => service.linkCustomer(deps.pool, user.id, code));
}

export const routes: Record<string, Route> = {
  "/api/me": async (deps, user) => {
    try {
      const actor = await staffOf(deps, user);
      return { id: user.id, name: user.first_name ?? "", bot: deps.botUsername, role: actor.role };
    } catch (error) {
      if (error instanceof NotAMemberError) return { id: user.id, name: user.first_name ?? "", bot: deps.botUsername, role: null };
      throw error;
    }
  },

  "/api/business/create": async ({ pool }, user, body) => {
    const { business } = await service.createBusiness(pool, user.id, schemas.createBusiness.parse(body));
    return businessView(business);
  },
  "/api/business": async (deps, user) => businessView(await service.getBusiness(deps.pool, await staffOf(deps, user))),
  "/api/business/update": async (deps, user, body) => {
    const { hours, ...rest } = schemas.updateBusiness.parse(body);
    const changes: BusinessChanges = hours === undefined ? rest : { ...rest, hours: parseHours(hours) };
    return businessView(await service.updateBusiness(deps.pool, await staffOf(deps, user), changes));
  },

  "/api/zones": zonesWithFee,
  "/api/zones/create": async (deps, user, body) => {
    const { name, fee } = schemas.createZone.parse(body);
    const actor = await staffOf(deps, user);
    const zone = await service.createZone(deps.pool, actor, name);
    if (fee !== undefined) await service.setZoneFee(deps.pool, actor, zone!.id, fee);
    return zonesWithFee(deps, user);
  },
  "/api/zones/rename": async (deps, user, body) => {
    const { zoneId, name } = schemas.renameZone.parse(body);
    await service.renameZone(deps.pool, await staffOf(deps, user), zoneId, name);
    return zonesWithFee(deps, user);
  },
  "/api/zones/active": async (deps, user, body) => {
    const { zoneId, active } = schemas.zoneActive.parse(body);
    await service.setZoneActive(deps.pool, await staffOf(deps, user), zoneId, active);
    return zonesWithFee(deps, user);
  },
  "/api/zones/fee": async (deps, user, body) => {
    const { zoneId, fee, conditions } = schemas.zoneFee.parse(body);
    await service.setZoneFee(deps.pool, await staffOf(deps, user), zoneId, fee, conditions || undefined);
    return zonesWithFee(deps, user);
  },

  "/api/staff/drivers": async (deps, user) => service.listDrivers(deps.pool, await staffOf(deps, user)),
  "/api/staff/add": async (deps, user, body) => {
    const { telegramId, role } = schemas.addMember.parse(body);
    const actor = await staffOf(deps, user);
    await service.addMember(deps.pool, actor, telegramId, role);
    return service.listDrivers(deps.pool, actor);
  },
  "/api/staff/driver-active": async (deps, user, body) => {
    const { driverId, active } = schemas.driverActive.parse(body);
    const actor = await staffOf(deps, user);
    await service.setDriverActive(deps.pool, actor, driverId, active);
    return service.listDrivers(deps.pool, actor);
  },

  "/api/orders/zones": async (deps, user) => {
    const actor = await staffOf(deps, user);
    const zones = await service.listActiveZones(deps.pool, actor);
    return Promise.all(
      zones.map(async (zone) => {
        const coverage = await service.getZoneFee(deps.pool, actor, zone.id);
        return { id: zone.id, name: zone.name, fee: coverage.covered ? coverage.fee : null };
      }),
    );
  },
  "/api/orders/create": async (deps, user, body) => {
    const actor = await staffOf(deps, user);
    const form = schemas.createOrder.parse(body);
    const order = await service.submitOrder(deps.pool, actor, { ...form, notes: form.notes || undefined });
    return { order, code: await service.getConfirmationCode(deps.pool, actor, order.id) };
  },

  "/api/dispatch": dispatchBoard,
  "/api/dispatch/advance": async (deps, user, body) => {
    const actor = await staffOf(deps, user);
    const order = await service.advanceOrder(deps.pool, actor, orderRef.parse(body).orderId);
    await notifyCustomer(deps.api, deps.pool, actor, order.id, order.state);
    return dispatchBoard(deps, user);
  },
  "/api/dispatch/cancel": async (deps, user, body) => {
    const { orderId, confirmed } = schemas.cancel.parse(body);
    const actor = await staffOf(deps, user);
    const order = await service.cancelOrder(deps.pool, actor, orderId, confirmed);
    await notifyCustomer(deps.api, deps.pool, actor, order.id, order.state);
    return dispatchBoard(deps, user);
  },
  "/api/dispatch/assign": async (deps, user, body) => {
    const { orderId, driverId, confirmed } = schemas.assign.parse(body);
    const actor = await staffOf(deps, user);
    let notified = true;
    const order = await service.dispatchOrder(deps.pool, actor, orderId, driverId, confirmed, async (telegramId, message) => {
      try {
        await deps.api.sendMessage(telegramId, message);
      } catch {
        notified = false;
      }
    });
    await notifyCustomer(deps.api, deps.pool, actor, order.id, order.state);
    return { notified, ...(await dispatchBoard(deps, user)) };
  },

  "/api/deliveries": deliveries,
  "/api/deliveries/state": async (deps, user, body) => {
    const { orderId, state } = schemas.deliveryState.parse(body);
    const actor = await staffOf(deps, user);
    const order = await service.updateDeliveryState(deps.pool, actor, orderId, state);
    await notifyCustomer(deps.api, deps.pool, actor, order.id, order.state);
    return deliveries(deps, user);
  },
  "/api/deliveries/note": async (deps, user, body) => {
    const { orderId, note } = schemas.note.parse(body);
    await service.reportNovelty(deps.pool, await staffOf(deps, user), orderId, note);
    return deliveries(deps, user);
  },

  "/api/reports": async (deps, user, body) => {
    const { from, to, ...rest } = schemas.report.parse(body);
    const filter: OrderReportFilter = { ...rest, ...(from && to ? parseRange(`${from} ${to}`) : {}) };
    const actor = await staffOf(deps, user);
    const [report, zones, drivers] = await Promise.all([
      service.reportOrders(deps.pool, actor, filter),
      service.listZones(deps.pool, actor),
      service.listDrivers(deps.pool, actor),
    ]);
    return { ...report, zones, drivers };
  },

  "/api/customer/order": async (deps, user, body) => {
    const { actor, orderId } = await linked(deps, user, body);
    const order = await service.getOrder(deps.pool, actor, orderId);
    return { id: order.id, items: order.items, address: order.address, fee: order.fee, confirmed: order.confirmed_at !== null };
  },
  "/api/customer/confirm": async (deps, user, body) => {
    const { actor, orderId } = await linked(deps, user, body);
    const order = await service.confirmOrder(deps.pool, actor, orderId);
    return { id: order.id, confirmed: order.confirmed_at !== null };
  },
  "/api/customer/status": async (deps, user, body) => {
    const { actor, orderId } = await linked(deps, user, body);
    const status = await service.getOrderStatus(deps.pool, actor, orderId);
    return status.available ? { available: true, state: status.state satisfies OrderState } : { available: false };
  },
};
