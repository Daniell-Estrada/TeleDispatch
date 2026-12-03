import { Api, InputFile } from "grammy";
import { join } from "node:path";
import { configSchema } from "../src/shared/index";

const config = configSchema.pick({ BOT_TOKEN: true, TELEGRAM_API_ROOT: true }).parse(process.env);
const api = new Api(config.BOT_TOKEN, config.TELEGRAM_API_ROOT ? { apiRoot: config.TELEGRAM_API_ROOT } : undefined);
await api.setMyProfilePhoto({ type: "static", photo: new InputFile(join(import.meta.dir, "../assets/bot-icon.png")) });
console.log("Foto de perfil del bot actualizada");
