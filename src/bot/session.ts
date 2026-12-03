import type { Bot, Context } from "grammy";

type Clear = (telegramId: number) => boolean;

const registry = new WeakMap<Bot, Map<string, Clear>>();

/** Registers a flow's pending-input state so any command can reset it. */
export function trackInput(bot: Bot, name: string, clear: Clear): void {
  const flows = registry.get(bot) ?? new Map<string, Clear>();
  flows.set(name, clear);
  registry.set(bot, flows);
}

/** Clears every flow's pending input for a user; returns the names that had state. */
export function clearInputs(bot: Bot, telegramId: number): string[] {
  const cleared: string[] = [];
  for (const [name, clear] of registry.get(bot) ?? []) if (clear(telegramId)) cleared.push(name);
  return cleared;
}

/** Commands reset any half-finished input so text is never captured by a stale flow. */
export function registerSession(bot: Bot): void {
  bot.on("message:text", async (ctx, next) => {
    const text = ctx.message.text;
    if (!text.startsWith("/")) return next();
    const cleared = clearInputs(bot, ctx.from.id);
    if (/^\/cancel(@\w+)?(\s|$)/.test(text)) {
      await ctx.reply(
        cleared.includes("order")
          ? "Pedido cancelado. No se guardó nada."
          : cleared.includes("zone-conditions")
            ? "Listo. La tarifa quedó guardada sin condiciones."
            : cleared.length > 0
            ? "Acción cancelada. No se guardó nada."
            : "No hay nada que cancelar.",
      );
      return;
    }
    return next();
  });
}

/** Removes the inline buttons of the message a callback came from (avoids double taps). */
export async function dropButtons(ctx: Context): Promise<void> {
  try {
    await ctx.editMessageReplyMarkup();
  } catch {
    // message too old or already edited: nothing to clean up
  }
}

export function money(value: number | string): string {
  const amount = Number(value);
  return Number.isFinite(amount) ? `$${amount.toLocaleString("es-CO")}` : String(value);
}
