import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import type { OrderState } from "../domain/repositories";
import * as service from "../domain/services";
import { NotFoundError, ValidationError } from "../shared/auth";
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

const MAX_FAILURES = 10;
const WINDOW_MS = 10 * 60 * 1000;

export function registerCustomerFlow(bot: Bot, pool: Pool, now: () => number = Date.now): void {
  const failures = new Map<number, number[]>();

  /** Limits wrong-code guesses per Telegram user so confirmation codes cannot be brute-forced. */
  const attempt = async <T>(ctx: Context, run: () => Promise<T>): Promise<T | undefined> => {
    const id = ctx.from!.id;
    const recent = (failures.get(id) ?? []).filter((at) => now() - at < WINDOW_MS);
    failures.set(id, recent);
    if (recent.length >= MAX_FAILURES) {
      const minutes = Math.max(1, Math.ceil((WINDOW_MS - (now() - recent[0]!)) / 60000));
      await ctx.reply(`Demasiados intentos con códigos incorrectos. Intenta de nuevo en ${minutes} minuto(s).`);
      return undefined;
    }
    try {
      return await run();
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ValidationError) recent.push(now());
      throw error;
    }
  };

  bot.command("confirm", (ctx) =>
    guarded(ctx, async () => {
      const code = ctx.match.trim().toLowerCase();
      if (!code) {
        await ctx.reply("Envía el código de tu pedido junto al comando, por ejemplo: /confirm 1-a3f2b1c4");
        return;
      }
      const linked = await attempt(ctx, () => service.linkCustomer(pool, ctx.from!.id, code));
      if (!linked) return;
      const { actor, orderId } = linked;
      const order = await service.getOrder(pool, actor, orderId);
      await ctx.reply(`Pedido #${order.id}\n${order.items}\nDirección: ${order.address}\nDomicilio: ${money(order.fee)}\n\n¿Es correcto?`, {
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
      await ctx.reply(`Pedido #${order.id} confirmado. ¡Gracias!`);
    });
  });

  bot.command("status", (ctx) =>
    guarded(ctx, async () => {
      if (!ctx.match.trim()) {
        await ctx.reply("Envía el código de tu pedido junto al comando, por ejemplo: /status 1-a3f2b1c4");
        return;
      }
      const linked = await attempt(ctx, () => service.linkCustomer(pool, ctx.from!.id, ctx.match));
      if (!linked) return;
      const { actor, orderId } = linked;
      const status = await service.getOrderStatus(pool, actor, orderId);
      await ctx.reply(
        status.available
          ? `Tu pedido #${status.orderId} está ${STATE_LABELS[status.state]}.`
          : "El negocio no tiene habilitada la consulta de estado de pedidos.",
      );
    }),
  );
}
