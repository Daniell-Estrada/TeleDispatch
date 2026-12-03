import { afterEach, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL must point to a real PostgreSQL for main tests");

const entry = join(import.meta.dir, "../../src/main.ts");

type Stub = { root: string; methods: string[]; waitFor: (method: string) => Promise<void>; stop: () => void };

function startStub(getMeOk: boolean): Stub {
  const methods: string[] = [];
  const waiters = new Map<string, () => void>();
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const method = new URL(request.url).pathname.split("/").pop() ?? "";
      methods.push(method);
      waiters.get(method)?.();
      if (method === "getMe") {
        if (!getMeOk) return Response.json({ ok: false, error_code: 401, description: "Unauthorized" }, { status: 401 });
        return Response.json({ ok: true, result: { id: 1, is_bot: true, first_name: "Stub", username: "stub_bot" } });
      }
      if (method === "getUpdates") return new Promise((resolve) => setTimeout(() => resolve(Response.json({ ok: true, result: [] })), 20));
      return Response.json({ ok: true, result: true });
    },
  });
  return {
    root: `http://127.0.0.1:${server.port}`,
    methods,
    waitFor: (method) => (methods.includes(method) ? Promise.resolve() : new Promise((resolve) => waiters.set(method, resolve))),
    stop: () => void server.stop(true),
  };
}

function spawnMain(env: Record<string, string>) {
  return Bun.spawn(["bun", "run", entry], {
    cwd: tmpdir(),
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      BOT_TOKEN: env.BOT_TOKEN ?? "",
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
}

const stubs: Stub[] = [];
function stub(getMeOk: boolean): Stub {
  const s = startStub(getMeOk);
  stubs.push(s);
  return s;
}
afterEach(() => {
  for (const s of stubs.splice(0)) s.stop();
});

describe("entry point", () => {
  test("exits 1 without BOT_TOKEN", async () => {
    const child = spawnMain({ DATABASE_URL: databaseUrl });
    expect(await child.exited).toBe(1);
    expect(await new Response(child.stderr).text()).toContain("BOT_TOKEN");
  });

  test("exits 1 when the database is unreachable", async () => {
    const s = stub(true);
    const child = spawnMain({
      BOT_TOKEN: "123:abc",
      DATABASE_URL: "postgres://x:y@127.0.0.1:1/none",
      TELEGRAM_API_ROOT: s.root,
    });
    expect(await child.exited).toBe(1);
    const stderr = await new Response(child.stderr).text();
    expect(stderr).toContain("base de datos");
    expect(stderr).not.toContain("    at ");
  });

  test("exits 1 when the token is rejected", async () => {
    const s = stub(false);
    const child = spawnMain({ BOT_TOKEN: "123:abc", DATABASE_URL: databaseUrl, TELEGRAM_API_ROOT: s.root });
    expect(await child.exited).toBe(1);
    const stderr = await new Response(child.stderr).text();
    expect(stderr).toContain("Token");
    expect(stderr).not.toContain("    at ");
  });

  test("polls Telegram and exits 0 on SIGTERM", async () => {
    const s = stub(true);
    const child = spawnMain({ BOT_TOKEN: "123:abc", DATABASE_URL: databaseUrl, TELEGRAM_API_ROOT: s.root });
    await s.waitFor("getUpdates");
    expect(s.methods).toContain("getMe");
    expect(child.exitCode).toBeNull();
    child.kill("SIGTERM");
    expect(await child.exited).toBe(0);
  });
});
