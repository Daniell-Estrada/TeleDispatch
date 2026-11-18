import { Bot } from "grammy";
import type { Pool } from "pg";
import { registerBusinessFlow } from "./business";
import { registerCustomerFlow } from "./customer";
import { registerDispatchFlow } from "./dispatch";
import { registerDriverFlow } from "./driver";
import { registerOrdersFlow } from "./orders";
import { registerReportsFlow } from "./reports";
import { registerStaffFlow } from "./staff";
import { registerZonesFlow } from "./zones";

export function createBot(token: string, pool: Pool, apiRoot?: string): Bot {
  const bot = new Bot(token, apiRoot ? { client: { apiRoot } } : undefined);
  registerCustomerFlow(bot, pool);
  registerBusinessFlow(bot, pool);
  registerZonesFlow(bot, pool);
  registerStaffFlow(bot, pool);
  registerOrdersFlow(bot, pool);
  registerDispatchFlow(bot, pool);
  registerDriverFlow(bot, pool);
  registerReportsFlow(bot, pool);
  return bot;
}
