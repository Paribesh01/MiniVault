import type { FastifyInstance } from "fastify";
import type { Services } from "../services/index.js";
import { bearerToken } from "./auth.js";
import { createFolderBody } from "./schemas.js";

export const folderRoutes = (app: FastifyInstance, { auth, folders }: Services) => {
  app.post("/folders", async (request, reply) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    const { id, name } = await folders.create(projectId, createFolderBody.parse(request.body));
    return reply.status(201).send({ folder: { id, name } });
  });
};
