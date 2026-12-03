import { Bot } from "grammy";
import type { Pool } from "pg";
import { createBot } from "../../src/bot";

export interface Sent {
  chatId: number;
  text: string;
  buttons: { text: string; data: string }[];
}

interface InlineMarkup {
  inline_keyboard?: { text: string; callback_data?: string }[][];
}

export function botHarness(pool: Pool, webAppUrl?: string) {
  const bot = createBot("123:test", pool, undefined, webAppUrl);
  const sent: Sent[] = [];
  const unreachable = new Set<number>();
  const calls: { method: string; payload: unknown }[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    if (method !== "sendMessage") return { ok: true, result: true } as never;
    const { chat_id, text, reply_markup } = payload as { chat_id: number; text: string; reply_markup?: unknown };
    if (unreachable.has(chat_id)) throw new Error("Forbidden: bot was blocked by the user");
    const markup = reply_markup ? (JSON.parse(JSON.stringify(reply_markup)) as InlineMarkup) : {};
    const buttons = (markup.inline_keyboard ?? []).flat().flatMap((b) => (b.callback_data ? [{ text: b.text, data: b.callback_data }] : []));
    sent.push({ chatId: chat_id, text, buttons });
    return { ok: true, result: true } as never;
  });
  bot.botInfo = { id: 1, is_bot: true, first_name: "t", username: "t_bot" } as Bot["botInfo"];
  let updateId = 0;

  const say = (from: number, text: string) =>
    bot.handleUpdate({
      update_id: ++updateId,
      message: {
        message_id: updateId,
        date: 0,
        chat: { id: from, type: "private", first_name: "u" },
        from: { id: from, is_bot: false, first_name: "u" },
        text,
        ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]!.length }] } : {}),
      },
    });

  const press = (from: number, data: string) =>
    bot.handleUpdate({
      update_id: ++updateId,
      callback_query: {
        id: String(updateId),
        chat_instance: "ci",
        from: { id: from, is_bot: false, first_name: "u" },
        data,
        message: { message_id: updateId, date: 0, chat: { id: from, type: "private", first_name: "u" } },
      },
    });

  const to = (chatId: number) => sent.filter((message) => message.chatId === chatId);
  const last = (chatId: number) => to(chatId).at(-1)!.text;

  const find = (chatId: number, label: string): string => {
    for (const message of [...to(chatId)].reverse()) {
      const button = message.buttons.find((candidate) => candidate.text.includes(label));
      if (button) return button.data;
    }
    throw new Error(`No button containing "${label}" was offered to ${chatId}`);
  };

  const tap = (chatId: number, label: string) => press(chatId, find(chatId, label));

  return { bot, sent, calls, unreachable, say, press, to, last, find, tap };
}
