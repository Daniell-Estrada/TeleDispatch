import { createHmac, timingSafeEqual } from "node:crypto";
import { AuthorizationError } from "../shared/auth";

export interface WebAppUser {
  id: number;
  first_name?: string;
  username?: string;
  language_code?: string;
}

const MAX_AGE_SECONDS = 24 * 60 * 60;

/** Validates the `initData` string a Mini App sends, as described in the Telegram Mini Apps docs. */
export function validateInitData(raw: string, botToken: string, now = Date.now()): WebAppUser {
  const params = new URLSearchParams(raw);
  const hash = params.get("hash");
  if (!hash) throw new AuthorizationError("Sesión de Telegram inválida.");
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(dataCheckString).digest();
  const received = Buffer.from(hash, "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    throw new AuthorizationError("Sesión de Telegram inválida.");
  }

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || now / 1000 - authDate > MAX_AGE_SECONDS) {
    throw new AuthorizationError("La sesión de Telegram expiró. Vuelve a abrir la aplicación.");
  }

  const user = JSON.parse(params.get("user") ?? "null") as WebAppUser | null;
  if (!user || typeof user.id !== "number") throw new AuthorizationError("Sesión de Telegram inválida.");
  return user;
}
