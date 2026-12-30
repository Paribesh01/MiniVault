import type { FastifyInstance } from "fastify";
import type { Token } from "../dal/token-dal.js";
import type { Services } from "../services/index.js";
import { bearerToken } from "./auth.js";
import { createTokenBody, idParams } from "./schemas.js";

export const showToken = (token: Token) => ({
  id: token.id,
  name: token.name,
  access: token.access,
  env: token.environment_slug,
  createdAt: token.created_at,
});

export const tokenRoutes = (app: FastifyInstance, { auth, tokens }: Services) => {
  app.get("/tokens", async (request) => {
    const { projectId } = await auth.authorize(bearerToken(request), "owner");
    return { tokens: (await tokens.list(projectId)).map(showToken) };
  });

  app.post("/tokens", async (request, reply) => {
    const { projectId } = await auth.authorize(bearerToken(request), "owner");
    const token = await tokens.create(projectId, createTokenBody.parse(request.body));
    return reply.status(201).send({ token });
  });

  app.delete("/tokens/:id", async (request, reply) => {
    const { projectId } = await auth.authorize(bearerToken(request), "owner");
    await tokens.cancel(projectId, idParams.parse(request.params).id);
    return reply.status(204).send();
  });
};
