import { join } from "node:path";
import type { Pool } from "pg";
import { resolveStaffActor } from "../domain/auth";
import { AuthorizationError, NotAMemberError } from "../shared/auth";
import { validateInitData } from "./init-data";

const INDEX = join(import.meta.dir, "public", "index.html");

export function createWebServer(pool: Pool, botToken: string, port: number) {
  return Bun.serve({
    port,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method === "GET" && pathname === "/") return new Response(Bun.file(INDEX));
      if (request.method === "POST" && pathname === "/api/me") {
        try {
          const raw = (request.headers.get("authorization") ?? "").replace(/^tma /, "");
          const user = validateInitData(raw, botToken);
          const actor = await resolveStaffActor(pool, user.id);
          return Response.json({ name: user.first_name ?? "", role: actor.role, businessId: actor.businessId });
        } catch (error) {
          if (error instanceof AuthorizationError) {
            return Response.json({ error: error.message }, { status: error instanceof NotAMemberError ? 403 : 401 });
          }
          console.error("Error en la API web:", error);
          return Response.json({ error: "Ocurrió un error inesperado." }, { status: 500 });
        }
      }
      return new Response("No encontrado", { status: 404 });
    },
  });
}
