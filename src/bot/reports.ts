import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import * as service from "../domain/services";
import type { OrderReportFilter, OrderState } from "../domain/repositories";
import { ValidationError } from "../shared/auth";
import type { AuthContext } from "./auth";
import { guarded } from "./business";
import { STATE_LABELS } from "./dispatch";

const MAX_LISTED = 20;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(text: string): Date {
  const date = new Date(`${text}T00:00:00-05:00`);
  if (!DATE.test(text) || Number.isNaN(date.getTime())) {
    throw new ValidationError("Fecha no válida, usa el formato AAAA-MM-DD");
  }
  return date;
}

function parseRange(input: string): Pick<OrderReportFilter, "from" | "to"> {
  const [first, second, ...rest] = input.trim().split(/\s+/);
  if (!first || !second || rest.length > 0) {
    throw new ValidationError("Envía dos fechas: AAAA-MM-DD AAAA-MM-DD");
  }
  const from = startOfDay(first);
  const to = new Date(startOfDay(second).getTime() + DAY_MS);
  if (to <= from) throw new ValidationError("La fecha final no puede ser anterior a la inicial");
  return { from, to };
}

export function registerReportsFlow(bot: Bot, pool: Pool): void {
  const filters = new Map<number, OrderReportFilter>();
  const awaitingDates = new Set<number>();
  const actorOf = (ctx: Context) => (ctx as unknown as AuthContext).actor;

  const show = async (ctx: Context, telegramId: number) => {
    const filter = filters.get(telegramId) ?? {};
    const actor = actorOf(ctx);
    const [report, zones, drivers] = await Promise.all([
      service.reportOrders(pool, actor, filter),
      service.listZones(pool, actor),
      service.listDrivers(pool, actor),
    ]);
    const driverLabel = (driverId: number | null) =>
      driverId === null ? "sin asignar" : `domiciliario ${drivers.find((d) => d.id === driverId)?.telegram_id ?? driverId}`;
    const lines = [
      `Pedidos encontrados: ${report.orders.length}`,
      "Por estado:",
      ...report.byState.map((row) => `- ${STATE_LABELS[row.state]}: ${row.count}`),
      "Por domiciliario:",
      ...report.byDriver.map((row) => `- ${driverLabel(row.driver_id)}: ${row.count}`),
      "Pedidos:",
      ...report.orders
        .slice(0, MAX_LISTED)
        .map((order) => `#${order.id} - ${STATE_LABELS[order.state]} - ${order.address}`),
    ];
    if (report.orders.length > MAX_LISTED) lines.push(`Se muestran ${MAX_LISTED} de ${report.orders.length}.`);
    const keyboard = new InlineKeyboard();
    for (const state of Object.keys(STATE_LABELS) as OrderState[]) {
      keyboard.text(STATE_LABELS[state], `rep:state:${state}`);
    }
    keyboard.row();
    for (const driver of drivers) keyboard.text(`Domiciliario ${driver.telegram_id}`, `rep:driver:${driver.id}`).row();
    for (const zone of zones) keyboard.text(`Zona ${zone.name}`, `rep:zone:${zone.id}`);
    keyboard.row().text("Rango de fechas", "rep:dates").text("Quitar filtros", "rep:clear");
    await ctx.reply(lines.join("\n"), { reply_markup: keyboard });
  };

  const update = (ctx: Context, change: (filter: OrderReportFilter) => OrderReportFilter) =>
    guarded(ctx, async () => {
      const id = ctx.from!.id;
      filters.set(id, change(filters.get(id) ?? {}));
      await show(ctx, id);
    });

  bot.command("reports", (ctx) => {
    filters.delete(ctx.from!.id);
    awaitingDates.delete(ctx.from!.id);
    return guarded(ctx, () => show(ctx, ctx.from!.id));
  });

  bot.callbackQuery(/^rep:state:(\w+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await update(ctx, (filter) => ({ ...filter, state: ctx.match[1] as OrderState }));
  });

  bot.callbackQuery(/^rep:driver:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await update(ctx, (filter) => ({ ...filter, driverId: Number(ctx.match[1]) }));
  });

  bot.callbackQuery(/^rep:zone:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await update(ctx, (filter) => ({ ...filter, zoneId: Number(ctx.match[1]) }));
  });

  bot.callbackQuery("rep:clear", async (ctx) => {
    await ctx.answerCallbackQuery();
    await update(ctx, () => ({}));
  });

  bot.callbackQuery("rep:dates", async (ctx) => {
    await ctx.answerCallbackQuery();
    awaitingDates.add(ctx.from.id);
    await ctx.reply("Envía el rango de fechas como AAAA-MM-DD AAAA-MM-DD, por ejemplo 2026-11-01 2026-11-18.");
  });

  bot.on("message:text", async (ctx, next) => {
    if (!awaitingDates.has(ctx.from.id) || ctx.message.text.startsWith("/")) return next();
    awaitingDates.delete(ctx.from.id);
    const input = ctx.message.text;
    await update(ctx, (filter) => ({ ...filter, ...parseRange(input) }));
  });
}
