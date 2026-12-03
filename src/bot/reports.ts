import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import * as service from "../domain/services";
import type { OrderReportFilter, OrderState } from "../domain/repositories";
import { ValidationError } from "../shared/auth";
import type { AuthContext } from "./auth";
import { guarded } from "./business";
import { trackInput } from "./session";
import { STATE_LABELS } from "./dispatch";

const MAX_LISTED = 20;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(text: string): Date {
  const date = new Date(`${text}T00:00:00-05:00`);
  const [y, m, d] = text.split("-").map(Number);
  const real = new Date(Date.UTC(y!, m! - 1, d!));
  const exists = real.getUTCFullYear() === y && real.getUTCMonth() === m! - 1 && real.getUTCDate() === d;
  if (!DATE.test(text) || Number.isNaN(date.getTime()) || !exists) {
    throw new ValidationError("Fecha no válida, usa el formato AAAA-MM-DD");
  }
  return date;
}

export function parseRange(input: string): Pick<OrderReportFilter, "from" | "to"> {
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
  trackInput(bot, "reports", (id) => {
    const had = awaitingDates.delete(id);
    return had;
  });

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
    const active: string[] = [];
    if (filter.state) active.push(STATE_LABELS[filter.state]);
    if (filter.driverId !== undefined) active.push(driverLabel(filter.driverId));
    if (filter.zoneId !== undefined) active.push(`zona ${zones.find((z) => z.id === filter.zoneId)?.name ?? filter.zoneId}`);
    if (filter.from && filter.to) {
      const day = (d: Date) => new Date(d.getTime() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
      active.push(`${day(filter.from)} a ${day(new Date(filter.to.getTime() - DAY_MS))}`);
    }
    const lines = [
      `Pedidos encontrados: ${report.orders.length}`,
      `Filtros: ${active.length ? active.join(", ") : "ninguno"}`,
      "",
      "Por estado:",
      ...(report.byState.length ? report.byState.map((row) => `- ${STATE_LABELS[row.state]}: ${row.count}`) : ["- sin datos"]),
      "Por domiciliario:",
      ...(report.byDriver.length ? report.byDriver.map((row) => `- ${driverLabel(row.driver_id)}: ${row.count}`) : ["- sin datos"]),
      "Pedidos:",
      ...(report.orders.length ? [] : ["- ninguno"]),
      ...report.orders
        .slice(0, MAX_LISTED)
        .map((order) => `${order.items} - ${STATE_LABELS[order.state]} - ${order.address}`),
    ];
    if (report.orders.length > MAX_LISTED) lines.push(`Se muestran ${MAX_LISTED} de ${report.orders.length}.`);
    const keyboard = new InlineKeyboard();
    (Object.keys(STATE_LABELS) as OrderState[]).forEach((state, index) => {
      keyboard.text(STATE_LABELS[state], `rep:state:${state}`);
      if (index % 2 === 1) keyboard.row();
    });
    keyboard.row();
    for (const driver of drivers) keyboard.text(`Domiciliario ${driver.telegram_id}`, `rep:driver:${driver.id}`).row();
    zones.forEach((zone, index) => {
      keyboard.text(`Zona ${zone.name}`, `rep:zone:${zone.id}`);
      if (index % 2 === 1) keyboard.row();
    });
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
    await ctx.reply("Envía el rango de fechas como AAAA-MM-DD AAAA-MM-DD, por ejemplo 2026-11-01 2026-11-18. /cancel para volver.");
  });

  bot.on("message:text", async (ctx, next) => {
    if (!awaitingDates.has(ctx.from.id) || ctx.message.text.startsWith("/")) return next();
    awaitingDates.delete(ctx.from.id);
    const input = ctx.message.text;
    let range: ReturnType<typeof parseRange>;
    try {
      range = parseRange(input);
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      awaitingDates.add(ctx.from.id);
      await ctx.reply(`${error.message}. Inténtalo de nuevo o usa /cancel.`);
      return;
    }
    await update(ctx, (filter) => ({ ...filter, ...range }));
  });
}
