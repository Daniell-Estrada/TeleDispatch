import { z } from "zod";

export const configSchema = z.object({
  BOT_TOKEN: z.string().min(1, "BOT_TOKEN es obligatorio"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL es obligatorio"),
  TELEGRAM_API_ROOT: z.string().min(1).optional(),
});

export type Config = z.infer<typeof configSchema>;
