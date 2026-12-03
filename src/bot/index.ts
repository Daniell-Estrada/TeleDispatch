import { Bot } from "grammy";
import type { Pool } from "pg";
import { registerBusinessFlow } from "./business";
import { registerCustomerFlow } from "./customer";
import { registerDispatchFlow } from "./dispatch";
import { registerDriverFlow } from "./driver";
import { registerOrdersFlow } from "./orders";
import { registerReportsFlow } from "./reports";
import { registerSession } from "./session";
import { registerStaffFlow } from "./staff";
import { registerZonesFlow } from "./zones";

export function createBot(token: string, pool: Pool, apiRoot?: string, webAppUrl?: string): Bot {
  const bot = new Bot(token, apiRoot ? { client: { apiRoot } } : undefined);
  bot.catch(async (error) => {
    console.error("Error no controlado:", error.error);
    try {
      await error.ctx.reply("Ocurrió un error inesperado. Inténtalo de nuevo en un momento.");
    } catch {
      // the chat is unreachable; nothing else to do
    }
  });
  registerSession(bot);
  registerCustomerFlow(bot, pool);
  registerBusinessFlow(bot, pool, webAppUrl);
  registerZonesFlow(bot, pool);
  registerStaffFlow(bot, pool);
  registerOrdersFlow(bot, pool);
  registerDispatchFlow(bot, pool);
  registerDriverFlow(bot, pool);
  registerReportsFlow(bot, pool);
  return bot;
}
