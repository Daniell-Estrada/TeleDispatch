import { NotFoundError, ValidationError } from "./auth";

const MAX_FAILURES = 10;
const WINDOW_MS = 10 * 60 * 1000;

export type CodeAttempt = <T>(telegramId: number, run: () => Promise<T>) => Promise<T>;

/** Limits wrong-code guesses per Telegram user so confirmation codes cannot be brute-forced. */
export function codeAttempts(now: () => number = Date.now): CodeAttempt {
  const failures = new Map<number, number[]>();
  return async (telegramId, run) => {
    const recent = (failures.get(telegramId) ?? []).filter((at) => now() - at < WINDOW_MS);
    failures.set(telegramId, recent);
    if (recent.length >= MAX_FAILURES) {
      const minutes = Math.max(1, Math.ceil((WINDOW_MS - (now() - recent[0]!)) / 60000));
      throw new ValidationError(`Demasiados intentos con códigos incorrectos. Intenta de nuevo en ${minutes} minuto(s)`);
    }
    try {
      return await run();
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ValidationError) recent.push(now());
      throw error;
    }
  };
}
