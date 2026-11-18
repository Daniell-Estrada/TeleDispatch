import type { Context, MiddlewareFn } from "grammy";
import type { Pool } from "pg";
import { resolveStaffActor } from "../domain/auth";
import { AuthorizationError, type StaffActor } from "../shared/auth";

export type AuthContext = Context & { actor: StaffActor };

export function authMiddleware(pool: Pool): MiddlewareFn<Context> {
  return async (ctx, next) => {
    if (!ctx.from) return;
    try {
      (ctx as AuthContext).actor = await resolveStaffActor(pool, ctx.from.id);
    } catch (error) {
      if (!(error instanceof AuthorizationError)) throw error;
      await ctx.reply(error.message);
      return;
    }
    await next();
  };
}
