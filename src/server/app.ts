import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyServerOptions } from "fastify";
import { ZodError } from "zod";
import type { Db } from "./db/connection.js";
import { DecryptionError } from "./lib/crypto.js";
import { AppError } from "./lib/errors.js";
import { auditRoutes } from "./routes/audit-routes.js";
import { folderRoutes } from "./routes/folder-routes.js";
import { importRoutes } from "./routes/import-routes.js";
import { projectRoutes } from "./routes/project-routes.js";
import { secretRoutes } from "./routes/secret-routes.js";
import { tokenRoutes } from "./routes/token-routes.js";
import { createServices, type ServiceConfig } from "./services/index.js";

// The built web page. The path is the same from src/server and dist/server.
const webRoot = fileURLToPath(new URL("../../web/dist", import.meta.url));

type Options = ServiceConfig & { db: Db; logger?: FastifyServerOptions["logger"] };

export const buildApp = ({ db, logger = false, ...config }: Options) => {
  const app = Fastify({ logger });
  const services = createServices(db, config);

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ error: "NOT_FOUND", message: "No such route" }),
  );

  app.setErrorHandler((error, request, reply) => {
    const send = (status: number, code: string, message: string) =>
      reply.status(status).send({ error: code, message });

    if (error instanceof AppError) return send(error.status, error.code, error.message);
    if (error instanceof ZodError) {
      const problems = error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`);
      return send(400, "BAD_REQUEST", problems.join("; "));
    }
    if (error instanceof DecryptionError) {
      request.log.error("Stored data failed its integrity check");
      return send(500, "DECRYPTION_FAILED", error.message);
    }
    // Fastify's own errors, such as broken JSON. The original message can quote
    // the request body, which may hold a secret, so it is not repeated.
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return send(status, "BAD_REQUEST", "The request could not be read. Is it valid JSON?");
    }
    request.log.error(error);
    return send(500, "INTERNAL_ERROR", "Something went wrong");
  });

  projectRoutes(app, services);
  folderRoutes(app, services);
  secretRoutes(app, services);
  importRoutes(app, services);
  tokenRoutes(app, services);
  auditRoutes(app, services);

  if (existsSync(webRoot)) {
    app.register(fastifyStatic, {
      root: webRoot,
      // The page may only load its own files, so injected scripts can't run.
      setHeaders: (response) =>
        response.header(
          "content-security-policy",
          "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        ),
    });
  }

  return app;
};
