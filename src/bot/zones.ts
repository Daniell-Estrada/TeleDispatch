import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import * as service from "../domain/services";
import type { AuthContext } from "./auth";
import { guarded } from "./business";
import { money, trackInput } from "./session";

type Pending =
  | { kind: "create" }
  | { kind: "rename"; zoneId: number }
  | { kind: "fee"; zoneId: number }
  | { kind: "conditions"; zoneId: number; fee: number };

type ZoneListing = Awaited<ReturnType<typeof service.listZones>>;

const NO_CONDITIONS = "-";

/** Accepts "3000", "$3.000" or "3,000"; a dot or comma followed by exactly three digits is a thousands separator. */
function parseFee(input: string): number {
  const text = input.replace(/[$\s]/g, "").replace(/(?<=\d)[.,](?=\d{3}(\D|$))/g, "");
  return Number(text);
}

function describe(zone: ZoneListing[number]): string {
  const fee = zone.fee === null ? "sin tarifa" : `tarifa ${money(zone.fee)}`;
  const conditions = zone.conditions === null ? "" : ` (${zone.conditions})`;
  return `${zone.name} - ${zone.active ? "activa" : "inactiva"}, ${fee}${conditions}`;
}

function zonesKeyboard(zones: ZoneListing): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const zone of zones) {
    keyboard
      .text(`Renombrar ${zone.name}`, `zone:rename:${zone.id}`)
      .text(`Tarifa ${zone.name}`, `zone:fee:${zone.id}`)
      .row()
      .text(`${zone.active ? "Desactivar" : "Activar"} ${zone.name}`, `zone:toggle:${zone.id}`)
      .row();
  }
  return keyboard.text("Nueva zona", "zone:new");
}

export function registerZonesFlow(bot: Bot, pool: Pool): void {
  const pending = new Map<number, Pending>();
  const actorOf = (ctx: Context) => (ctx as unknown as AuthContext).actor;
  trackInput(bot, "zones", (id) => pending.get(id)?.kind !== "conditions" && pending.delete(id));
  trackInput(bot, "zone-conditions", (id) => pending.get(id)?.kind === "conditions" && pending.delete(id));

  const show = async (ctx: Context) => {
    const zones = await service.listZones(pool, actorOf(ctx));
    const body =
      zones.length === 0
        ? "Aún no hay zonas. Crea la primera con «Nueva zona»."
        : zones.map(describe).join("\n");
    await ctx.reply(`Zonas de cobertura:\n${body}`, { reply_markup: zonesKeyboard(zones) });
  };

  bot.command("zones", (ctx) => {
    pending.delete(ctx.from!.id);
    return guarded(ctx, () => show(ctx));
  });

  bot.callbackQuery("zone:new", async (ctx) => {
    await ctx.answerCallbackQuery();
    pending.set(ctx.from.id, { kind: "create" });
    await ctx.reply("Envía el nombre de la nueva zona (barrio o sector). /cancel para volver.");
  });

  bot.callbackQuery(/^zone:rename:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    pending.set(ctx.from.id, { kind: "rename", zoneId: Number(ctx.match[1]) });
    await ctx.reply("Envía el nuevo nombre de la zona.");
  });

  bot.callbackQuery(/^zone:fee:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    pending.set(ctx.from.id, { kind: "fee", zoneId: Number(ctx.match[1]) });
    await ctx.reply("Envía la tarifa de domicilio para esta zona, por ejemplo 3000.");
  });

  bot.callbackQuery(/^zone:toggle:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded(ctx, async () => {
      const zoneId = Number(ctx.match[1]);
      const zones = await service.listZones(pool, actorOf(ctx));
      const zone = zones.find((candidate) => candidate.id === zoneId);
      await service.setZoneActive(pool, actorOf(ctx), zoneId, !(zone?.active ?? false));
      await show(ctx);
    });
  });

  bot.on("message:text", async (ctx, next) => {
    const state = pending.get(ctx.from.id);
    if (!state || ctx.message.text.startsWith("/")) return next();
    pending.delete(ctx.from.id);
    const input = ctx.message.text;
    await guarded(ctx, async () => {
      switch (state.kind) {
        case "create":
          await service.createZone(pool, actorOf(ctx), input);
          break;
        case "rename":
          await service.renameZone(pool, actorOf(ctx), state.zoneId, input);
          break;
        case "fee": {
          const fee = parseFee(input);
          await service.setZoneFee(pool, actorOf(ctx), state.zoneId, fee);
          pending.set(ctx.from.id, { kind: "conditions", zoneId: state.zoneId, fee });
          await ctx.reply(`Envía las condiciones de la tarifa o "${NO_CONDITIONS}" si no hay. (/cancel para volver)`);
          return;
        }
        case "conditions":
          await service.setZoneFee(
            pool,
            actorOf(ctx),
            state.zoneId,
            state.fee,
            input === NO_CONDITIONS ? undefined : input,
          );
          break;
      }
      await show(ctx);
    }, () => pending.set(ctx.from.id, state));
  });
}
