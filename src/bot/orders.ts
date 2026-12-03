import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import * as service from "../domain/services";
import { requireStaff } from "../shared/auth";
import type { AuthContext } from "./auth";
import { guarded } from "./business";
import { dropButtons, money, trackInput } from "./session";

const TEXT_PROMPTS = {
  customerName: "¿Cuál es el nombre del cliente?",
  customerPhone: "¿Cuál es el teléfono del cliente?",
  items: "¿Qué productos pidió el cliente?",
  address: "¿Cuál es la dirección de entrega?",
  notes: 'Envía las notas del pedido o "-" si no hay.',
  paymentMethod: "¿Cuál es el método de pago?",
};

type TextField = keyof typeof TEXT_PROMPTS;
type Step = TextField | "zone" | "confirm";

const STEPS: Step[] = ["customerName", "customerPhone", "items", "address", "zone", "notes", "paymentMethod", "confirm"];
const NO_NOTES = "-";
const QUESTIONS: Step[] = STEPS.filter((step) => step !== "confirm");
const progress = (step: Step) => `Paso ${QUESTIONS.indexOf(step) + 1} de ${QUESTIONS.length}. `;

interface Form {
  step: Step;
  answers: Partial<Record<TextField, string>>;
  zone?: { id: number; name: string };
  lastPrompt?: number;
}

const cancelKeyboard = () => new InlineKeyboard().text("Cancelar", "order:cancel");

export function registerOrdersFlow(bot: Bot, pool: Pool): void {
  const forms = new Map<number, Form>();
  const actorOf = (ctx: Context) => (ctx as unknown as AuthContext).actor;
  trackInput(bot, "order", (id) => forms.delete(id));

  const prompt = async (ctx: Context, form: Form) => {
    if (form.lastPrompt !== undefined && ctx.chat) {
      await ctx.api.editMessageReplyMarkup(ctx.chat.id, form.lastPrompt).catch(() => undefined);
      form.lastPrompt = undefined;
    }
    const remember = (sent: { message_id?: number }) => {
      form.lastPrompt = sent.message_id;
    };
    if (form.step === "zone") {
      const zones = await service.listActiveZones(pool, actorOf(ctx));
      if (zones.length === 0) {
        forms.delete(ctx.from!.id);
        await ctx.reply("No hay zonas activas. Pide a un administrador que configure las zonas.");
        return;
      }
      const keyboard = new InlineKeyboard();
      for (const zone of zones) keyboard.text(zone.name, `order:zone:${zone.id}`).row();
      remember(await ctx.reply(`${progress("zone")}Elige la zona de entrega.`, { reply_markup: keyboard.text("Cancelar", "order:cancel") }));
    } else if (form.step === "confirm") {
      const { customerName, customerPhone, items, address, notes, paymentMethod } = form.answers;
      const keyboard = new InlineKeyboard().text("Confirmar", "order:confirm").text("Cancelar", "order:cancel");
      await ctx.reply(
        [
          "Resumen del pedido:",
          `Cliente: ${customerName} (${customerPhone})`,
          `Productos: ${items}`,
          `Dirección: ${address}`,
          `Zona: ${form.zone!.name}`,
          `Notas: ${notes === NO_NOTES ? "-" : notes}`,
          `Pago: ${paymentMethod}`,
        ].join("\n"),
        { reply_markup: keyboard },
      );
    } else {
      remember(await ctx.reply(`${progress(form.step)}${TEXT_PROMPTS[form.step]}`, { reply_markup: cancelKeyboard() }));
    }
  };

  const advance = (form: Form) => {
    form.step = STEPS[STEPS.indexOf(form.step) + 1]!;
  };

  bot.command("neworder", (ctx) =>
    guarded(ctx, async () => {
      requireStaff(actorOf(ctx), "register_order");
      const form: Form = { step: "customerName", answers: {} };
      forms.set(ctx.from!.id, form);
      await prompt(ctx, form);
    }),
  );

  bot.callbackQuery("order:cancel", async (ctx) => {
    await ctx.answerCallbackQuery();
    await dropButtons(ctx);
    forms.delete(ctx.from.id);
    await ctx.reply("Pedido cancelado. No se guardó nada.");
  });

  bot.callbackQuery(/^order:zone:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const form = forms.get(ctx.from.id);
    if (form?.step !== "zone") return;
    await guarded(ctx, async () => {
      const zoneId = Number(ctx.match[1]);
      const coverage = await service.getZoneFee(pool, actorOf(ctx), zoneId);
      if (!coverage.covered) {
        await ctx.reply("Esa zona no tiene cobertura. Elige otra zona o cancela el pedido.");
        return;
      }
      await dropButtons(ctx);
      const zones = await service.listActiveZones(pool, actorOf(ctx));
      form.zone = { id: zoneId, name: zones.find((zone) => zone.id === zoneId)?.name ?? String(zoneId) };
      await ctx.reply(`Zona ${form.zone.name}: la tarifa de domicilio es ${money(coverage.fee)}.`);
      advance(form);
      await prompt(ctx, form);
    });
  });

  bot.callbackQuery("order:confirm", async (ctx) => {
    await ctx.answerCallbackQuery();
    const form = forms.get(ctx.from.id);
    if (form?.step !== "confirm") return;
    await dropButtons(ctx);
    forms.delete(ctx.from.id);
    await guarded(ctx, async () => {
      const { customerName, customerPhone, items, address, notes, paymentMethod } = form.answers;
      const order = await service.submitOrder(pool, actorOf(ctx), {
        customerName: customerName!,
        customerPhone: customerPhone!,
        items: items!,
        address: address!,
        zoneId: form.zone!.id,
        notes: notes === NO_NOTES ? undefined : notes,
        paymentMethod: paymentMethod!,
      });
      const code = await service.getConfirmationCode(pool, actorOf(ctx), order.id);
      await ctx.reply(
        `Pedido #${order.id} registrado en estado recibido. Tarifa de domicilio: ${money(order.fee)}.\n` +
          `Código para el cliente: ${code}\nEl cliente debe enviarlo al bot con /confirm ${code}`,
      );
    });
  });

  bot.on("message:text", async (ctx, next) => {
    const form = forms.get(ctx.from.id);
    if (!form || ctx.message.text.startsWith("/") || !(form.step in TEXT_PROMPTS)) return next();
    form.answers[form.step as TextField] = ctx.message.text;
    advance(form);
    await guarded(ctx, () => prompt(ctx, form));
  });
}
