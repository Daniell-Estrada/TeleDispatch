import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import * as service from "../domain/services";
import type { OrderState } from "../domain/repositories";
import type { AuthContext } from "./auth";
import { guarded } from "./business";
import { notifyCustomer } from "./notify";
import { dropButtons } from "./session";

export const STATE_LABELS: Record<OrderState, string> = {
  received: "recibido",
  in_preparation: "en preparación",
  ready_for_pickup: "listo para recoger",
  assigned: "asignado",
  on_the_way: "en camino",
  delivered: "entregado",
  cancelled: "cancelado",
};

type DispatchOrder = Awaited<ReturnType<typeof service.listDispatch>>["orders"][number];

export function orderKeyboard(order: DispatchOrder): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (order.state === "received") keyboard.text("Pasar a preparación", `dispatch:adv:${order.id}`);
  if (order.state === "in_preparation") keyboard.text("Marcar listo para recoger", `dispatch:adv:${order.id}`);
  if (order.state === "ready_for_pickup") keyboard.text("Asignar domiciliario", `dispatch:assign:${order.id}`);
  if (order.state === "assigned") keyboard.text("Reasignar domiciliario", `dispatch:assign:${order.id}`);
  return keyboard.text("Cancelar pedido", `dispatch:cancel:${order.id}`);
}

export function registerDispatchFlow(
  bot: Bot,
  pool: Pool,
  send: service.DriverNotifier = async (telegramId, message) => {
    await bot.api.sendMessage(telegramId, message);
  },
): void {
  const actorOf = (ctx: Context) => (ctx as unknown as AuthContext).actor;

  const driverLabel = async (ctx: Context, driverId: number | string) => {
    const { drivers } = await service.listDispatch(pool, actorOf(ctx));
    const found = drivers.find((d) => d.id === Number(driverId));
    return found ? String(found.telegram_id) : String(driverId);
  };

  const showOrder = async (ctx: Context, order: DispatchOrder) => {
    await ctx.reply(
      `Pedido #${order.id} - ${STATE_LABELS[order.state]}\n${order.items}\n${order.address}`,
      { reply_markup: orderKeyboard(order) },
    );
  };

  bot.command("dispatch", (ctx) =>
    guarded(ctx, async () => {
      const { orders, drivers } = await service.listDispatch(pool, actorOf(ctx));
      if (orders.length === 0) {
        await ctx.reply("No hay pedidos activos.");
        return;
      }
      const load = drivers.map((d) => `Domiciliario ${d.telegram_id}: ${d.load} en camino`).join("\n");
      await ctx.reply(`Domiciliarios activos:\n${load || "Ninguno. Un administrador puede vincularlos con /staff."}`);
      for (const order of orders) await showOrder(ctx, order);
    }),
  );

  bot.callbackQuery(/^dispatch:adv:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded(ctx, async () => {
      const order = await service.advanceOrder(pool, actorOf(ctx), Number(ctx.match[1]));
      await dropButtons(ctx);
      await ctx.reply(`Pedido #${order.id} ahora está ${STATE_LABELS[order.state]}.`, { reply_markup: orderKeyboard(order) });
      await notifyCustomer(ctx.api, pool, actorOf(ctx), order.id, order.state);
    });
  });

  bot.callbackQuery(/^dispatch:cancel:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await dropButtons(ctx);
    const keyboard = new InlineKeyboard()
      .text("Cancelar pedido", `dispatch:cancelok:${ctx.match[1]}`)
      .text("Conservar pedido", "dispatch:no");
    await ctx.reply(`¿Cancelar el pedido #${ctx.match[1]}? Esta acción no se puede deshacer.`, { reply_markup: keyboard });
  });

  bot.callbackQuery(/^dispatch:cancelok:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await dropButtons(ctx);
    await guarded(ctx, async () => {
      const order = await service.cancelOrder(pool, actorOf(ctx), Number(ctx.match[1]), true);
      await ctx.reply(`Pedido #${order.id} cancelado.`);
      await notifyCustomer(ctx.api, pool, actorOf(ctx), order.id, order.state);
    });
  });

  bot.callbackQuery(/^dispatch:assign:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded(ctx, async () => {
      const { drivers } = await service.listDispatch(pool, actorOf(ctx));
      if (drivers.length === 0) {
        await ctx.reply("No hay domiciliarios activos. Un administrador puede vincularlos o activarlos con /staff.");
        return;
      }
      const keyboard = new InlineKeyboard();
      for (const driver of drivers) {
        keyboard.text(`Domiciliario ${driver.telegram_id} (${driver.load} en camino)`, `dispatch:pick:${ctx.match[1]}:${driver.id}`).row();
      }
      await ctx.reply(`Elige el domiciliario para el pedido #${ctx.match[1]}.`, { reply_markup: keyboard });
    });
  });

  bot.callbackQuery(/^dispatch:pick:(\d+):(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await dropButtons(ctx);
    await guarded(ctx, async () => {
      const keyboard = new InlineKeyboard()
        .text("Confirmar", `dispatch:ok:${ctx.match[1]}:${ctx.match[2]}`)
        .text("Cancelar", "dispatch:no");
      await ctx.reply(`¿Asignar el pedido #${ctx.match[1]} al domiciliario ${await driverLabel(ctx, ctx.match[2]!)}?`, {
        reply_markup: keyboard,
      });
    });
  });

  bot.callbackQuery(/^dispatch:ok:(\d+):(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await dropButtons(ctx);
    await guarded(ctx, async () => {
      let notified = true;
      const order = await service.dispatchOrder(
        pool,
        actorOf(ctx),
        Number(ctx.match[1]),
        Number(ctx.match[2]),
        true,
        async (telegramId, message) => {
          try {
            await send(telegramId, message);
          } catch {
            notified = false;
          }
        },
      );
      const who = await driverLabel(ctx, order.driver_id!);
      await ctx.reply(
        notified
          ? `Pedido #${order.id} asignado al domiciliario ${who}. Se le notificó.`
          : `Pedido #${order.id} asignado al domiciliario ${who}, pero no se pudo notificar al domiciliario. Avísale directamente.`,
      );
      await notifyCustomer(ctx.api, pool, actorOf(ctx), order.id, order.state);
    });
  });

  bot.callbackQuery("dispatch:no", async (ctx) => {
    await ctx.answerCallbackQuery();
    await dropButtons(ctx);
    await ctx.reply("Acción cancelada. No se hizo ningún cambio.");
  });
}
