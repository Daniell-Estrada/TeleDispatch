import { Bot } from "grammy";
import type { Pool } from "pg";
import { registerBusinessFlow } from "./business";

export function createBot(token: string, pool: Pool): Bot {
  const bot = new Bot(token);
  registerBusinessFlow(bot, pool);
  return bot;
}
