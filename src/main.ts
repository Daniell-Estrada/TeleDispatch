import { createBot } from "./bot/index";
import { DEFAULT_COMMANDS } from "./bot/business";
import { publishBotProfile } from "./bot/profile";
import { createPool } from "./db/index";
import { codeAttempts } from "./shared/attempts";
import { configSchema } from "./shared/index";
import { createWebServer } from "./web/server";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: string }).code
      ? ` (Código: ${(error as { code?: string }).code})`
      : '';
    return error.message + code;
  }
  return String(error);
}

const parsed = configSchema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  fail(`Error de configuracion: ${problems}. Revisa .env.example.`);
}
const config = parsed.data;

const pool = createPool(config.DATABASE_URL);
try {
  await pool.query("select 1");
} catch (error) {
  await pool.end().catch(() => undefined);
  fail(`No se pudo conectar a la base de datos: ${describe(error)}`);
}

const attempts = codeAttempts();
const bot = createBot(config.BOT_TOKEN, pool, { apiRoot: config.TELEGRAM_API_ROOT, attempts });
let botUsername = "";
try {
  const me = await bot.api.getMe();
  botUsername = me.username;
  console.log(`Bot @${me.username} autenticado`);
  await bot.api.setMyCommands(DEFAULT_COMMANDS).catch((error) => console.warn(`No se pudo publicar el menú de comandos: ${describe(error)}`));
  await publishBotProfile(bot.api, config.WEBAPP_URL).catch((error) => console.warn(`No se pudo publicar el perfil del bot: ${describe(error)}`));
} catch (error) {
  await pool.end().catch(() => undefined);
  fail(`Token de Telegram invalido o Telegram inaccesible: ${describe(error)}`);
}

const web = config.WEBAPP_URL ? createWebServer({ pool, api: bot.api, attempts, botUsername, botToken: config.BOT_TOKEN }, config.PORT) : undefined;
if (web) console.log(`Mini App en ${config.WEBAPP_URL} (puerto ${web.port})`);

let stopping = false;
const shutdown = () => {
  if (stopping) return;
  stopping = true;
  console.log("Deteniendo el bot...");
  void web?.stop();
  void bot.stop();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

try {
  console.log("Bot en ejecucion (long polling)");
  await bot.start();
} catch (error) {
  await pool.end().catch(() => undefined);
  fail(`El bot se detuvo por un error: ${describe(error)}`);
}

await pool.end();
console.log("Bot detenido");
process.exit(0);
