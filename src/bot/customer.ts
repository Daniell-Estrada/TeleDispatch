import { Bot, InlineKeyboard } from "grammy";
import type { Pool } from "pg";
import type { OrderState } from "../domain/repositories";
import * as service from "../domain/services";
import { guarded } from "./business";

const STATE_LABELS: Record<OrderState, string> = {
  received: "recibido",
  in_preparation: "en preparación",
  ready_for_pickup: "listo para recoger",
  assigned: "asignado a un domiciliario",
  on_the_way: "en camino",
  delivered: "entregado",
  cancelled: "cancelado",
};

export function registerCustomerFlow(bot: Bot, pool: Pool): void {
  bot.command("confirm", (ctx) =>
    guarded(ctx, async () => {
      const code = ctx.match.trim().toLowerCase();
      const { actor, orderId } = await service.linkCustomer(pool, ctx.from!.id, code);
      const order = await service.getOrder(pool, actor, orderId);
      await ctx.reply(`Pedido #${order.id}\n${order.items}\n${order.address}`, {
        reply_markup: new InlineKeyboard().text("Confirmar pedido", `customer:confirm:${code}`),
      });
    }),
  );

  bot.callbackQuery(/^customer:confirm:(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded(ctx, async () => {
      const { actor, orderId } = await service.linkCustomer(pool, ctx.from.id, ctx.match[1]!);
      const order = await service.confirmOrder(pool, actor, orderId);
      await ctx.reply(`Pedido #${order.id} confirmado. ¡Gracias!`);
    });
  });

  bot.command("status", (ctx) =>
    guarded(ctx, async () => {
      const { actor, orderId } = await service.linkCustomer(pool, ctx.from!.id, ctx.match);
      const status = await service.getOrderStatus(pool, actor, orderId);
      await ctx.reply(
        status.available
          ? `Tu pedido #${status.orderId} está ${STATE_LABELS[status.state]}.`
          : "El negocio no tiene habilitada la consulta de estado de pedidos.",
      );
    }),
  );
}
