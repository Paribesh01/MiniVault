import type { FastifyInstance } from "fastify";
import type { Services } from "../services/index.js";
import { bearerToken } from "./auth.js";
import { listAuditQuery } from "./schemas.js";

export const auditRoutes = (app: FastifyInstance, { auth, audit }: Services) => {
  app.get("/audit", async (request) => {
    const actor = await auth.authorize(bearerToken(request), "owner");
    const events = await audit.list(actor, listAuditQuery.parse(request.query));
    return {
      events: events.map((e) => ({
        id: e.id,
        at: e.created_at,
        token: e.token_name,
        action: e.action,
        env: e.env,
        path: e.path,
        keys: e.keys,
        detail: e.detail,
      })),
    };
  });
};
