import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Pool } from "pg";
import { ZodError } from "zod";
import { resolveStaffActor } from "../domain/auth";
import type { BusinessChanges, BusinessRow } from "../domain/repositories";
import * as service from "../domain/services";
import {
  AlreadyRegisteredError,
  AuthorizationError,
  NotAMemberError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from "../shared/auth";
import { authMiddleware, type AuthContext } from "./auth";
import { formatHours, parseHours } from "./hours";
import { trackInput } from "./session";

const STEPS = ["name", "address", "contact"] as const;
type Step = (typeof STEPS)[number];
const PROMPTS: Record<Step, string> = {
  name: "Paso 1 de 3. ¿Cuál es el nombre de tu negocio?",
  address: "Paso 2 de 3. ¿Cuál es la dirección del negocio?",
  contact: "Paso 3 de 3. ¿Qué teléfono o usuario de contacto deben usar los clientes?",
};

type EditField = "name" | "address" | "phone" | "hours" | "cutoff";
const FIELD_PROMPTS: Record<EditField, string> = {
  name: "Envía el nuevo nombre del negocio.",
  address: "Envía la nueva dirección.",
  phone: "Envía el nuevo contacto.",
  hours: "Envía el horario de atención, por ejemplo: lun-vie 08:00-18:00, sab 09:00-13:00",
  cutoff: "Envía la hora límite de pedidos en formato HH:MM.",
};

function describeError(error: unknown): string | null {
  if (error instanceof SyntaxError) return "JSON no válido";
  if (error instanceof ZodError) return `Valor no válido: ${error.issues.map((i) => i.message).join("; ")}`;
  if (
    error instanceof AuthorizationError ||
    error instanceof AlreadyRegisteredError ||
    error instanceof NotFoundError ||
    error instanceof ValidationError
  ) {
    return error.message;
  }
  return null;
}

/** Runs a handler, answering domain errors in Spanish. `onInvalid` lets text flows keep waiting for a retry. */
export async function guarded(ctx: Context, action: () => Promise<void>, onInvalid?: () => void): Promise<void> {
  try {
    await action();
  } catch (error) {
    const message = describeError(error);
    if (message === null) throw error;
    const hint = error instanceof PermissionDeniedError ? " Usa /help para ver tus comandos." : "";
    const retryable = error instanceof ZodError || error instanceof SyntaxError || error instanceof ValidationError;
    if (onInvalid && retryable) {
      onInvalid();
      await ctx.reply(`${message.replace(/[.:]$/, "")}. Inténtalo de nuevo o usa /cancel.`);
    } else {
      await ctx.reply(`${message}.${hint}`.replace(/\.\.$/, "."));
    }
  }
}

const COMMANDS_BY_ROLE: Record<string, string[]> = {
  admin: [
    "/business - ver y editar el negocio",
    "/zones - zonas y tarifas",
    "/staff - empleados y domiciliarios",
    "/neworder - registrar un pedido",
    "/dispatch - despachar pedidos",
    "/reports - reportes",
  ],
  employee: ["/neworder - registrar un pedido", "/dispatch - despachar pedidos"],
  driver: ["/deliveries - ver mis entregas"],
};

export const DEFAULT_COMMANDS = [
  { command: "start", description: "Registrar tu negocio o ver ayuda" },
  { command: "help", description: "Ver los comandos disponibles" },
  { command: "confirm", description: "Confirmar un pedido con su código" },
  { command: "status", description: "Consultar el estado de un pedido" },
  { command: "cancel", description: "Cancelar lo que estés haciendo" },
];

const ROLE_MENUS: Record<string, { command: string; description: string }[]> = {
  admin: [
    { command: "business", description: "Ver y editar el negocio" },
    { command: "zones", description: "Zonas y tarifas" },
    { command: "staff", description: "Empleados y domiciliarios" },
    { command: "neworder", description: "Registrar un pedido" },
    { command: "dispatch", description: "Despachar pedidos" },
    { command: "reports", description: "Reportes" },
  ],
  employee: [
    { command: "neworder", description: "Registrar un pedido" },
    { command: "dispatch", description: "Despachar pedidos" },
  ],
  driver: [{ command: "deliveries", description: "Ver mis entregas" }],
};

/** Shows the role's commands in this chat's menu; a failure only means the menu stays generic. */
async function setRoleMenu(ctx: Context, role: string, webAppUrl?: string): Promise<void> {
  if (!ctx.chat) return;
  await ctx.api
    .setMyCommands([...(ROLE_MENUS[role] ?? []), ...DEFAULT_COMMANDS.filter((c) => c.command !== "confirm" && c.command !== "status")], {
      scope: { type: "chat", chat_id: ctx.chat.id },
    })
    .catch(() => undefined);
  const opensPanel = webAppUrl && (role === "admin" || role === "employee");
  await ctx.api
    .setChatMenuButton({
      chat_id: ctx.chat.id,
      menu_button: opensPanel ? { type: "web_app", text: "Abrir panel", web_app: { url: webAppUrl } } : { type: "commands" },
    })
    .catch(() => undefined);
}

const CUSTOMER_HELP = [
  "Si eres cliente:",
  "/confirm <código> - confirmar tu pedido",
  "/status <código> - consultar el estado",
];

export const NOT_REGISTERED_HELP =
  "Aún no estás registrado en ningún negocio. Si eres cliente, usa /confirm <código> con el código de tu pedido. Si quieres registrar tu negocio, usa /start.";

async function helpText(pool: Pool, telegramId: number, ctx?: Context, webAppUrl?: string): Promise<string> {
  try {
    const actor = await resolveStaffActor(pool, telegramId);
    if (ctx) await setRoleMenu(ctx, actor.role, webAppUrl);
    return ["Comandos disponibles:", ...(COMMANDS_BY_ROLE[actor.role] ?? []), "/cancel - cancelar lo que estés haciendo"].join("\n");
  } catch (error) {
    if (!(error instanceof NotAMemberError)) throw error;
    return ["Bot de domicilios.", ...CUSTOMER_HELP, "/start - registrar tu negocio"].join("\n");
  }
}

function summary(business: BusinessRow): string {
  return [
    `Nombre: ${business.name}`,
    `Dirección: ${business.address}`,
    `Contacto: ${business.phone ?? "-"}`,
    `Horario: ${formatHours(business.hours)}`,
    `Hora límite de pedidos: ${business.parameters.order_cutoff_time ?? "-"}`,
    `Avisos de estado al cliente: ${business.customer_status_enabled ? "activados" : "desactivados"}`,
  ].join("\n");
}

const keyboard = new InlineKeyboard()
  .text("Nombre", "edit:name").text("Dirección", "edit:address").text("Contacto", "edit:phone").row()
  .text("Horario", "edit:hours").text("Hora límite", "edit:cutoff").row()
  .text("Avisos de estado", "toggle:status");

function parseChange(field: EditField, value: string): BusinessChanges {
  switch (field) {
    case "hours":
      return { hours: parseHours(value) };
    case "cutoff":
      return { orderCutoffTime: value };
    default:
      return { [field]: value };
  }
}

export function registerBusinessFlow(bot: Bot, pool: Pool, webAppUrl?: string): void {
  const onboarding = new Map<number, { step: Step; answers: Partial<Record<Step, string>> }>();
  const editing = new Map<number, EditField>();

  trackInput(bot, "onboarding", (id) => onboarding.delete(id));
  trackInput(bot, "business", (id) => editing.delete(id));

  bot.command("help", (ctx) => guarded(ctx, async () => void (await ctx.reply(await helpText(pool, ctx.from!.id, ctx, webAppUrl)))));

  bot.command("start", (ctx) =>
    guarded(ctx, async () => {
      const telegramId = ctx.from!.id;
      try {
        await resolveStaffActor(pool, telegramId);
        await ctx.reply(`¡Bienvenido de nuevo!\n${await helpText(pool, telegramId, ctx, webAppUrl)}`);
      } catch (error) {
        if (!(error instanceof NotAMemberError)) throw error;
        onboarding.set(telegramId, { step: "name", answers: {} });
        await ctx.reply(
          "¡Hola! Soy el bot de domicilios.\n" +
            "• Si eres cliente, usa /confirm <código> con el código de tu pedido.\n" +
            "• Para registrar tu negocio responde las siguientes preguntas (/cancel para salir).\n\n" +
            PROMPTS.name,
        );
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
      await ctx.reply(`Negocio "${business.name}" creado. Eres su administrador. Usa /business para gestionarlo.`);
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
    await ctx.reply(`${FIELD_PROMPTS[field]} (/cancel para volver)`);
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
    await guarded(
      ctx,
      async () => {
        const updated = await service.updateBusiness(
          pool,
          (ctx as unknown as AuthContext).actor,
          parseChange(field, ctx.message.text),
        );
        await ctx.reply(`Listo, cambio guardado.\n\n${summary(updated)}`, { reply_markup: keyboard });
      },
      () => editing.set(ctx.from.id, field),
    );
  });
}
