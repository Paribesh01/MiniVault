import { randomBytes, randomUUID } from "node:crypto";
import { afterAll } from "vitest";
import { buildApp } from "../src/server/app.js";
import { createDb } from "../src/server/db/connection.js";
import { TEST_DATABASE_URL } from "./test-db.js";

export const ADMIN_TOKEN = "test-admin-token-test-admin-token";

// Starts the app on the test database. Everything it logs is kept in `logs`.
export const startApp = (poolSize?: number) => {
  const db = createDb(TEST_DATABASE_URL, poolSize);
  const logs: string[] = [];
  const app = buildApp({
    db,
    masterKey: randomBytes(32),
    adminToken: ADMIN_TOKEN,
    logger: { level: "trace", stream: { write: (line: string) => void logs.push(line) } },
  });
  afterAll(async () => {
    await app.close();
    await db.destroy();
  });

  const call = async (method: string, url: string, token?: string, body?: object) => {
    const response = await app.inject({
      method: method as "GET",
      url,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(body && { payload: body }),
    });
    return { status: response.statusCode, body: response.body ? response.json() : undefined };
  };

  // Each test gets its own project, so tests never see each other's data.
  const newProject = async () => {
    const name = `Test ${randomUUID()}`;
    const { body } = await call("POST", "/projects", ADMIN_TOKEN, { name });
    return {
      ...(body as { project: { id: string; name: string; slug: string }; token: string }),
      api: (method: string, url: string, payload?: object) =>
        call(method, url, body.token, payload),
    };
  };

  return { app, db, logs, call, newProject };
};
