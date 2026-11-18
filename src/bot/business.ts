import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import { ZodError } from "zod";
import { resolveStaffActor } from "../domain/auth";
import type { BusinessChanges, BusinessRow } from "../domain/repositories";
import * as service from "../domain/services";
import { AlreadyRegisteredError, AuthorizationError, NotAMemberError, NotFoundError } from "../shared/auth";
import { authMiddleware, type AuthContext } from "./auth";

const STEPS = ["name", "address", "contact"] as const;
type Step = (typeof STEPS)[number];
const PROMPTS: Record<Step, string> = {
  name: "What is the name of your business?",
  address: "What is its address?",
  contact: "What contact phone or handle should customers use?",
};

type EditField = "name" | "address" | "phone" | "hours" | "cutoff";
const FIELD_PROMPTS: Record<EditField, string> = {
  name: "Send the new business name.",
  address: "Send the new address.",
  phone: "Send the new contact.",
  hours: 'Send the opening hours as a JSON object, e.g. {"mon": "08:00-18:00"}.',
  cutoff: "Send the order cutoff time as HH:MM.",
};

function describeError(error: unknown): string | null {
  if (error instanceof SyntaxError) return "Invalid JSON";
  if (error instanceof ZodError) return `Invalid value: ${error.issues.map((i) => i.message).join("; ")}`;
  if (error instanceof AuthorizationError || error instanceof AlreadyRegisteredError || error instanceof NotFoundError) {
    return error.message;
  }
  return null;
}

async function guarded(ctx: Context, action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    const message = describeError(error);
    if (message === null) throw error;
    await ctx.reply(message);
  }
}

function summary(business: BusinessRow): string {
  return [
    `Name: ${business.name}`,
    `Address: ${business.address}`,
    `Contact: ${business.phone ?? "-"}`,
    `Hours: ${JSON.stringify(business.hours)}`,
    `Order cutoff: ${business.parameters.order_cutoff_time ?? "-"}`,
    `Customer status updates: ${business.customer_status_enabled ? "on" : "off"}`,
  ].join("\n");
}

const keyboard = new InlineKeyboard()
  .text("Name", "edit:name").text("Address", "edit:address").text("Contact", "edit:phone").row()
  .text("Hours", "edit:hours").text("Cutoff", "edit:cutoff").text("Toggle status updates", "toggle:status");

function parseChange(field: EditField, value: string): BusinessChanges {
  switch (field) {
    case "hours":
      return { hours: JSON.parse(value) };
    case "cutoff":
      return { orderCutoffTime: value };
    default:
      return { [field]: value };
  }
}

export function registerBusinessFlow(bot: Bot, pool: Pool): void {
  const onboarding = new Map<number, { step: Step; answers: Partial<Record<Step, string>> }>();
  const editing = new Map<number, EditField>();

  bot.command("start", (ctx) =>
    guarded(ctx, async () => {
      const telegramId = ctx.from!.id;
      try {
        await resolveStaffActor(pool, telegramId);
        await ctx.reply("Welcome back. Admins can use /business to view and edit the business.");
      } catch (error) {
        if (!(error instanceof NotAMemberError)) throw error;
        onboarding.set(telegramId, { step: "name", answers: {} });
        await ctx.reply(`Let's register your business. ${PROMPTS.name}`);
      }
    }),
  );

  bot.on("message:text", async (ctx, next) => {
    const state = onboarding.get(ctx.from.id);
    if (!state || ctx.message.text.startsWith("/")) return next();
    state.answers[state.step] = ctx.message.text;
    const nextStep = STEPS[STEPS.indexOf(state.step) + 1];
    if (nextStep) {
      state.step = nextStep;
      await ctx.reply(PROMPTS[nextStep]);
      return;
    }
    onboarding.delete(ctx.from.id);
    await guarded(ctx, async () => {
      const { business } = await service.createBusiness(pool, ctx.from.id, {
        name: state.answers.name!,
        address: state.answers.address!,
        contact: state.answers.contact!,
      });
      await ctx.reply(`Business "${business.name}" created. You are its admin. Use /business to manage it.`);
    });
  });

  bot.use(authMiddleware(pool));

  const show = (ctx: Context) =>
    guarded(ctx, async () => {
      const business = await service.getBusiness(pool, (ctx as AuthContext).actor);
      await ctx.reply(summary(business), { reply_markup: keyboard });
    });

  bot.command("business", (ctx) => {
    editing.delete(ctx.from!.id);
    return show(ctx);
  });

  bot.callbackQuery(/^edit:(name|address|phone|hours|cutoff)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const field = ctx.match[1] as EditField;
    editing.set(ctx.from.id, field);
    await ctx.reply(FIELD_PROMPTS[field]);
  });

  bot.callbackQuery("toggle:status", async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded(ctx, async () => {
      const actor = (ctx as unknown as AuthContext).actor;
      const current = await service.getBusiness(pool, actor);
      const updated = await service.updateBusiness(pool, actor, {
        customerStatusEnabled: !current.customer_status_enabled,
      });
      await ctx.reply(summary(updated), { reply_markup: keyboard });
    });
  });

  bot.on("message:text", async (ctx, next) => {
    const field = editing.get(ctx.from.id);
    if (!field || ctx.message.text.startsWith("/")) return next();
    editing.delete(ctx.from.id);
    await guarded(ctx, async () => {
      const updated = await service.updateBusiness(
        pool,
        (ctx as unknown as AuthContext).actor,
        parseChange(field, ctx.message.text),
      );
      await ctx.reply(summary(updated), { reply_markup: keyboard });
    });
  });
}
