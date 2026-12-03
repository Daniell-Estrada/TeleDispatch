import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import * as service from "../domain/services";
import type { OrderRow } from "../domain/repositories";
import type { AuthContext } from "./auth";
import { guarded } from "./business";
import { notifyCustomer } from "./notify";
import { dropButtons, trackInput } from "./session";

function orderKeyboard(order: OrderRow): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (order.state === "assigned") keyboard.text("Salí a entregar", `driver:go:${order.id}`);
  if (order.state === "on_the_way") keyboard.text("Marcar entregado", `driver:done:${order.id}`);
  return keyboard.text("Reportar novedad", `driver:note:${order.id}`);
}

export function registerDriverFlow(bot: Bot, pool: Pool): void {
  const novelties = new Map<number, number>();
  const actorOf = (ctx: Context) => (ctx as unknown as AuthContext).actor;
  trackInput(bot, "novelty", (id) => novelties.delete(id));

  bot.command("deliveries", (ctx) =>
    guarded(ctx, async () => {
      const orders = (await service.listOrders(pool, actorOf(ctx))).filter(
        (order) => order.state === "assigned" || order.state === "on_the_way",
      );
      if (orders.length === 0) {
        await ctx.reply("No tienes pedidos asignados.");
        return;
      }
      for (const order of orders) {
        await ctx.reply(`Pedido #${order.id} - ${order.state === "assigned" ? "por recoger" : "en camino"}\n${order.items}\nDirección: ${order.address}`, { reply_markup: orderKeyboard(order) });
      }
    }),
  );

  bot.callbackQuery(/^driver:(go|done):(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded(ctx, async () => {
      await dropButtons(ctx);
      const state = ctx.match[1] === "go" ? "on_the_way" : "delivered";
      const order = await service.updateDeliveryState(pool, actorOf(ctx), Number(ctx.match[2]), state);
      await ctx.reply(
        state === "on_the_way" ? `Pedido #${order.id} en camino.` : `Pedido #${order.id} entregado. ¡Buen trabajo!`,
        state === "on_the_way" ? { reply_markup: orderKeyboard(order) } : undefined,
      );
      await notifyCustomer(ctx.api, pool, actorOf(ctx), order.id, order.state);
    });
  });

  bot.callbackQuery(/^driver:note:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    novelties.set(ctx.from.id, Number(ctx.match[1]));
    await ctx.reply(`Escribe la novedad del pedido #${ctx.match[1]} (/cancel para volver).`);
  });

  bot.on("message:text", async (ctx, next) => {
    const orderId = novelties.get(ctx.from.id);
    if (orderId === undefined || ctx.message.text.startsWith("/")) return next();
    novelties.delete(ctx.from.id);
    await guarded(
      ctx,
      async () => {
        await service.reportNovelty(pool, actorOf(ctx), orderId, ctx.message.text);
        await ctx.reply(`Novedad registrada en el pedido #${orderId}.`);
      },
      () => novelties.set(ctx.from.id, orderId),
    );
  });
}
