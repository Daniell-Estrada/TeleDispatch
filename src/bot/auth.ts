import type { Context, MiddlewareFn } from "grammy";
import type { Pool } from "pg";
import { resolveStaffActor } from "../domain/auth";
import { AuthorizationError, NotAMemberError, type StaffActor } from "../shared/auth";
import { NOT_REGISTERED_HELP } from "./business";

export type AuthContext = Context & { actor: StaffActor };

export function authMiddleware(pool: Pool): MiddlewareFn<Context> {
  return async (ctx, next) => {
    if (!ctx.from) return;
    try {
      (ctx as AuthContext).actor = await resolveStaffActor(pool, ctx.from.id);
    } catch (error) {
      if (!(error instanceof AuthorizationError)) throw error;
      await ctx.reply(error instanceof NotAMemberError ? NOT_REGISTERED_HELP : error.message);
      return;
    }
    await next();
  };
}
