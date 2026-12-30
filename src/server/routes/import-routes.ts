import type { FastifyInstance } from "fastify";
import type { Services } from "../services/index.js";
import { bearerToken } from "./auth.js";
import { createImportBody, idParams } from "./schemas.js";

export const importRoutes = (app: FastifyInstance, { auth, imports }: Services) => {
  app.post("/imports", async (request, reply) => {
    const actor = await auth.authorize(bearerToken(request), "write");
    const { env, path, sourceEnv, sourcePath } = createImportBody.parse(request.body);
    const { id, position } = await imports.create(actor, {
      destination: { env, path },
      source: { env: sourceEnv, path: sourcePath },
    });
    return reply.status(201).send({ import: { id, position } });
  });

  app.delete("/imports/:id", async (request, reply) => {
    const actor = await auth.authorize(bearerToken(request), "write");
    await imports.delete(actor, idParams.parse(request.params).id);
    return reply.status(204).send();
  });
};
