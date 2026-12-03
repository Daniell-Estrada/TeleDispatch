import { join } from "node:path";
import { ZodError } from "zod";
import { describeError } from "../bot/business";
import { AlreadyRegisteredError, AuthorizationError, NotFoundError } from "../shared/auth";
import { routes, type ApiDeps } from "./api";
import { validateInitData, type WebAppUser } from "./init-data";

const PUBLIC = join(import.meta.dir, "public");
const ASSETS: Record<string, string> = {
  "/": join(PUBLIC, "index.html"),
  "/app.js": join(PUBLIC, "app.js"),
  "/app.css": join(PUBLIC, "app.css"),
  "/icon.png": join(import.meta.dir, "../../assets/bot-icon.png"),
};

function statusOf(error: unknown): number {
  if (error instanceof NotFoundError) return 404;
  if (error instanceof AlreadyRegisteredError) return 409;
  if (error instanceof AuthorizationError) return 403;
  return 400;
}

const REPLAY_WINDOW_MS = 2 * 60 * 1000;

async function readBody(request: Request): Promise<unknown> {
  const raw = await request.text();
  return raw ? JSON.parse(raw) : {};
}

export function createWebServer(deps: ApiDeps & { botToken: string }, port: number) {
  const handled = new Map<string, { at: number; response: Promise<Response> }>();

  const answer = async (route: (typeof routes)[string], user: WebAppUser, request: Request): Promise<Response> => {
    try {
      return Response.json(await route(deps, user, await readBody(request)));
    } catch (error) {
      const message = error instanceof ZodError ? error.issues.map((issue) => issue.message).join("; ") : describeError(error);
      if (message !== null) return Response.json({ error: message }, { status: statusOf(error) });
      console.error("Error en la API web:", error);
      return Response.json({ error: "Ocurrió un error inesperado." }, { status: 500 });
    }
  };

  const once = (key: string, run: () => Promise<Response>): Promise<Response> => {
    const now = Date.now();
    for (const [stale, entry] of handled) if (now - entry.at > REPLAY_WINDOW_MS) handled.delete(stale);
    const previous = handled.get(key);
    if (previous) return previous.response.then((response) => response.clone());
    const response = run();
    handled.set(key, { at: now, response });
    return response.then((first) => first.clone());
  };

  return Bun.serve({
    port,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const asset = ASSETS[pathname];
      if (request.method === "GET" && asset) return new Response(Bun.file(asset), { headers: { "Cache-Control": "no-cache" } });
      const route = routes[pathname];
      if (request.method !== "POST" || !route) return new Response("No encontrado", { status: 404 });

      let user: WebAppUser;
      try {
        user = validateInitData((request.headers.get("authorization") ?? "").replace(/^tma /, ""), deps.botToken);
      } catch (error) {
        if (!(error instanceof AuthorizationError)) throw error;
        return Response.json({ error: error.message }, { status: 401 });
      }

      const requestId = request.headers.get("x-request-id");
      return requestId ? once(`${user.id}:${requestId}`, () => answer(route, user, request)) : answer(route, user, request);
    },
  });
}
