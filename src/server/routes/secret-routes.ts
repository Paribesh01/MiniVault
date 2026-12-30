import type { FastifyInstance } from "fastify";
import type { Secret } from "../dal/secret-dal.js";
import type { Services } from "../services/index.js";
import { bearerToken } from "./auth.js";
import {
  createSecretBody,
  idParams,
  listSecretsQuery,
  listVersionsQuery,
  rollbackBody,
  updateSecretBody,
} from "./schemas.js";

const showSecret = (secret: Secret, value?: string) => ({
  id: secret.id,
  key: secret.key,
  version: secret.current_version,
  updatedAt: secret.updated_at,
  ...(value !== undefined && { value }),
});

export const secretRoutes = (app: FastifyInstance, { auth, secrets }: Services) => {
  app.get("/secrets", async (request) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    const { values, ...location } = listSecretsQuery.parse(request.query);
    const found = await secrets.list(projectId, location, values);
    return {
      secrets: found.secrets.map(({ secret, value, importedFrom }) => ({
        ...showSecret(secret, value),
        importedFrom: importedFrom ?? null,
      })),
      imports: found.imports,
    };
  });

  app.post("/secrets", async (request, reply) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    const secret = await secrets.create(projectId, createSecretBody.parse(request.body));
    return reply.status(201).send({ secret: showSecret(secret) });
  });

  app.get("/secrets/:id", async (request) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    const { secret, value } = await secrets.get(projectId, idParams.parse(request.params).id);
    return { secret: showSecret(secret, value) };
  });

  app.patch("/secrets/:id", async (request) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    const { id } = idParams.parse(request.params);
    const { value } = updateSecretBody.parse(request.body);
    return { secret: showSecret(await secrets.update(projectId, id, value)) };
  });

  app.get("/secrets/:id/versions", async (request) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    const { id } = idParams.parse(request.params);
    const { values } = listVersionsQuery.parse(request.query);
    const versions = await secrets.listVersions(projectId, id, values);
    return {
      versions: versions.map(({ version: { version, created_at }, value }) => ({
        version,
        createdAt: created_at,
        ...(value !== undefined && { value }),
      })),
    };
  });

  app.post("/secrets/:id/rollback", async (request) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    const { id } = idParams.parse(request.params);
    const { version } = rollbackBody.parse(request.body);
    return { secret: showSecret(await secrets.rollback(projectId, id, version)) };
  });

  app.delete("/secrets/:id", async (request, reply) => {
    const projectId = await auth.checkProjectToken(bearerToken(request));
    await secrets.delete(projectId, idParams.parse(request.params).id);
    return reply.status(204).send();
  });
};
