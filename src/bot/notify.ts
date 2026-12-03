import type { Api } from "grammy";
import type { Pool } from "pg";
import type { OrderState } from "../domain/repositories";
import * as service from "../domain/services";
import type { Actor } from "../shared/auth";

const CUSTOMER_LABELS: Record<OrderState, string> = {
  received: "recibido",
  in_preparation: "en preparación",
  ready_for_pickup: "listo para recoger",
  assigned: "asignado a un domiciliario",
  on_the_way: "en camino",
  delivered: "entregado",
  cancelled: "cancelado",
};

export const customerStateLabel = (state: OrderState) => CUSTOMER_LABELS[state];

/** Tells the customer about a state change when the business enabled status notices. Never throws. */
export async function notifyCustomer(api: Api, pool: Pool, actor: Actor, orderId: number, state: OrderState): Promise<void> {
  try {
    const notice = await service.getCustomerNotice(pool, actor, orderId);
    if (!notice.enabled || notice.telegramId === null) return;
    await api.sendMessage(notice.telegramId, `Tu pedido (${notice.items}) ahora está ${CUSTOMER_LABELS[state]}.`);
  } catch {
    // the customer may have blocked the bot or never opened a chat: the staff flow must not fail
  }
}
