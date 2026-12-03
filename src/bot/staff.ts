import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import type { DriverListingRow } from "../domain/repositories";
import * as service from "../domain/services";
import type { AuthContext } from "./auth";
import { guarded } from "./business";
import { trackInput } from "./session";

type LinkRole = "employee" | "driver";

const ROLE_LABELS: Record<LinkRole, string> = { employee: "empleado", driver: "domiciliario" };
const AVAILABILITY_LABELS: Record<string, string> = {
  available: "disponible",
  busy: "ocupado",
  offline: "fuera de línea",
};

function describe(driver: DriverListingRow): string {
  const availability = AVAILABILITY_LABELS[driver.availability] ?? driver.availability;
  return `${driver.telegram_id} - ${driver.active ? "activo" : "inactivo"}, ${availability}`;
}

function driversKeyboard(drivers: DriverListingRow[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const driver of drivers) {
    keyboard
      .text(
        driver.active ? `Desactivar ${driver.telegram_id}` : `Activar ${driver.telegram_id}`,
        `staff:toggle:${driver.id}`,
      )
      .row();
  }
  return keyboard;
}

const menuKeyboard = new InlineKeyboard()
  .text("Vincular empleado", "staff:add:employee")
  .text("Vincular domiciliario", "staff:add:driver")
  .row()
  .text("Ver domiciliarios", "staff:drivers");

export function registerStaffFlow(bot: Bot, pool: Pool): void {
  const pending = new Map<number, LinkRole>();
  const actorOf = (ctx: Context) => (ctx as unknown as AuthContext).actor;
  trackInput(bot, "staff", (id) => pending.delete(id));

  const showDrivers = async (ctx: Context) => {
    const drivers = await service.listDrivers(pool, actorOf(ctx));
    const body = drivers.length === 0 ? "Aún no hay domiciliarios." : drivers.map(describe).join("\n");
    await ctx.reply(`Domiciliarios:\n${body}`, { reply_markup: driversKeyboard(drivers) });
  };

  bot.command("staff", (ctx) => {
    pending.delete(ctx.from!.id);
    return guarded(ctx, async () => {
      await service.listDrivers(pool, actorOf(ctx));
      await ctx.reply("Personal del negocio. ¿Qué deseas hacer?", { reply_markup: menuKeyboard });
    });
  });

  bot.callbackQuery(/^staff:add:(employee|driver)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const role = ctx.match[1] as LinkRole;
    pending.set(ctx.from.id, role);
    await ctx.reply(`Envía el id numérico de Telegram del ${ROLE_LABELS[role]} que quieres vincular (puedes verlo con @userinfobot). /cancel para volver.`);
  });

  bot.callbackQuery("staff:drivers", async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded(ctx, () => showDrivers(ctx));
  });

  bot.callbackQuery(/^staff:toggle:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded(ctx, async () => {
      const driverId = Number(ctx.match[1]);
      const drivers = await service.listDrivers(pool, actorOf(ctx));
      const driver = drivers.find((candidate) => candidate.id === driverId);
      await service.setDriverActive(pool, actorOf(ctx), driverId, !(driver?.active ?? false));
      await showDrivers(ctx);
    });
  });

  bot.on("message:text", async (ctx, next) => {
    const role = pending.get(ctx.from.id);
    if (!role || ctx.message.text.startsWith("/")) return next();
    pending.delete(ctx.from.id);
    await guarded(
      ctx,
      async () => {
        await service.addMember(pool, actorOf(ctx), Number(ctx.message.text.trim()), role);
        await ctx.reply(`Listo: el ${ROLE_LABELS[role]} quedó vinculado al negocio.`);
        if (role === "driver") await showDrivers(ctx);
      },
      () => pending.set(ctx.from.id, role),
    );
  });
}
