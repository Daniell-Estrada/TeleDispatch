import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import type { OrderState } from "../domain/repositories";
import * as service from "../domain/services";
import { codeAttempts, type CodeAttempt } from "../shared/attempts";
import { guarded } from "./business";
import { dropButtons, money } from "./session";

const STATE_LABELS: Record<OrderState, string> = {
  received: "recibido",
  in_preparation: "en preparación",
  ready_for_pickup: "listo para recoger",
  assigned: "asignado a un domiciliario",
  on_the_way: "en camino",
  delivered: "entregado",
  cancelled: "cancelado",
};

export function registerCustomerFlow(bot: Bot, pool: Pool, attempts: CodeAttempt = codeAttempts()): void {
  const attempt = <T>(ctx: Context, run: () => Promise<T>) => attempts(ctx.from!.id, run);

  bot.command("confirm", (ctx) =>
    guarded(ctx, async () => {
      const code = ctx.match.trim().toLowerCase();
      if (!code) {
        await ctx.reply("Envía el código de tu pedido junto al comando, por ejemplo: /confirm 1-a3f2b1c4");
        return;
      }
      const { actor, orderId } = await attempt(ctx, () => service.linkCustomer(pool, ctx.from!.id, code));
      const order = await service.getOrder(pool, actor, orderId);
      await ctx.reply(`Tu pedido\n${order.items}\nDirección: ${order.address}\nDomicilio: ${money(order.fee)}\n\n¿Es correcto?`, {
        reply_markup: new InlineKeyboard().text("Confirmar pedido", `customer:confirm:${code}`),
      });
    }),
  );

  bot.callbackQuery(/^customer:confirm:(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await dropButtons(ctx);
    await guarded(ctx, async () => {
      const { actor, orderId } = await service.linkCustomer(pool, ctx.from.id, ctx.match[1]!);
      const order = await service.confirmOrder(pool, actor, orderId);
      await ctx.reply(`Tu pedido (${order.items}) quedó confirmado. ¡Gracias!`);
    });
  });

  bot.command("status", (ctx) =>
    guarded(ctx, async () => {
      if (!ctx.match.trim()) {
        await ctx.reply("Envía el código de tu pedido junto al comando, por ejemplo: /status 1-a3f2b1c4");
        return;
      }
      const { actor, orderId } = await attempt(ctx, () => service.linkCustomer(pool, ctx.from!.id, ctx.match));
      const status = await service.getOrderStatus(pool, actor, orderId);
      await ctx.reply(
        status.available
          ? `Tu pedido está ${STATE_LABELS[status.state]}.`
          : "El negocio no tiene habilitada la consulta de estado de pedidos.",
      );
    }),
  );
}
