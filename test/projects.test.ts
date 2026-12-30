import { describe, expect, it } from "vitest";
import { ADMIN_TOKEN, startApp } from "./helpers.js";

const { app, db, call, newProject } = startApp();

describe("projects", () => {
  it("creates dev, staging and prod, each with a root folder", async () => {
    const { project, api } = await newProject();
    const { body } = await api("GET", `/projects/${project.id}/environments`);
    expect(body.environments.map((e: { slug: string }) => e.slug)).toEqual([
      "dev",
      "staging",
      "prod",
    ]);
    const roots = await db("folders")
      .whereIn("environment_id", body.environments.map((e: { id: string }) => e.id))
      .where({ parent_id: null });
    expect(roots).toHaveLength(3);
  });

  it("stores only the hash of the token", async () => {
    const { project, token } = await newProject();
    const [row] = await db("api_tokens").where({ project_id: project.id });
    expect(row.token_hash).toHaveLength(32);
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it("tells a token which project it opens", async () => {
    const { project, api } = await newProject();
    expect((await api("GET", "/projects/current")).body.project).toEqual(project);
  });

  it("rejects a duplicate slug, a bad name and broken JSON", async () => {
    const { project } = await newProject();
    const create = (body: object) => call("POST", "/projects", ADMIN_TOKEN, body);
    expect((await create({ name: "x", slug: project.slug })).status).toBe(409);
    expect((await create({ name: "" })).status).toBe(400);
    expect((await create({ name: "a\u0000b" })).status).toBe(400);
    expect((await create({ name: "नेपाल" })).status).toBe(400);
    const broken = await app.inject({
      method: "POST",
      url: "/projects",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "content-type": "application/json" },
      payload: '{"name": hunter2',
    });
    expect(broken.statusCode).toBe(400);
    expect(broken.body).not.toContain("hunter2");
  });

  it("needs the right token for each call", async () => {
    const mine = await newProject();
    const other = await newProject();
    expect((await call("POST", "/projects", mine.token, { name: "x" })).status).toBe(401);
    expect((await call("GET", "/projects/current")).status).toBe(401);
    expect((await call("GET", "/projects/current", ADMIN_TOKEN)).status).toBe(401);
    const url = `/projects/${other.project.id}/environments`;
    expect((await mine.api("GET", url)).status).toBe(404);
  });
});
