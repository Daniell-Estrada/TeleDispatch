import { describe, expect, test } from "bun:test";
import { AuthorizationError } from "../../src/shared/auth";
import { validateInitData } from "../../src/web/init-data";
import { signInitData } from "../helpers/init-data";

const TOKEN = "123456:test-token";
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);

const sign = (fields: Record<string, string>, token = TOKEN) => signInitData(fields, token);

const user = JSON.stringify({ id: 42, first_name: "Ana" });
const fresh = { user, auth_date: String(NOW / 1000 - 60) };

describe("validateInitData", () => {
  test("accepts data signed with the bot token and returns the user", () => {
    expect(validateInitData(sign(fresh), TOKEN, NOW).id).toBe(42);
  });

  test("rejects data signed with another token", () => {
    expect(() => validateInitData(sign(fresh, "999:other"), TOKEN, NOW)).toThrow(AuthorizationError);
  });

  test("rejects data whose user was altered after signing", () => {
    const params = new URLSearchParams(sign(fresh));
    params.set("user", JSON.stringify({ id: 7, first_name: "Eva" }));
    expect(() => validateInitData(params.toString(), TOKEN, NOW)).toThrow(AuthorizationError);
  });

  test("rejects data without hash", () => {
    expect(() => validateInitData(new URLSearchParams(fresh).toString(), TOKEN, NOW)).toThrow(AuthorizationError);
  });

  test("rejects data older than 24 hours", () => {
    const stale = { user, auth_date: String(NOW / 1000 - 25 * 3600) };
    expect(() => validateInitData(sign(stale), TOKEN, NOW)).toThrow(AuthorizationError);
  });
});
