import { describe, expect, it } from "vitest";
import { startApp } from "./helpers.js";

const { db, call, newProject } = startApp();

type Limits = { access: "read" | "write" | "owner"; env?: string };

// A project with one secret in dev and one in prod, and a way to make tokens for it.
const setup = async () => {
  const project = await newProject();
  const { api } = project;
  const ids: Record<string, string> = {};
  for (const env of ["dev", "prod"]) {
    const { body } = await api("POST", "/secrets", { env, key: "KEY", value: `${env}-value` });
    ids[env] = body.secret.id;
  }
  let count = 0;
  const as = async (limits: Limits) => {
    const { body } = await api("POST", "/tokens", { name: `t${++count}`, ...limits });
    return (method: string, url: string, payload?: object) =>
      call(method, url, body.token, payload);
  };
  return { ...project, dev: ids.dev!, prod: ids.prod!, as };
};

const listTokens = async (api: Awaited<ReturnType<typeof newProject>>["api"]) =>
  (await api("GET", "/tokens")).body.tokens as { id: string; name: string; access: string }[];

describe("tokens", () => {
  it("a new project starts with one owner token", async () => {
    const { api } = await newProject();
    expect(await listTokens(api)).toMatchObject([{ name: "Owner", access: "owner", env: null }]);
  });

  it("a read token can read everything and change nothing", async () => {
    const { as, dev, project, api } = await setup();
    const { body } = await api("POST", "/imports", { env: "dev", sourceEnv: "prod" });
    const reader = await as({ access: "read" });

    for (const url of [
      `/secrets/${dev}`,
      `/secrets/${dev}/versions?values=true`,
      "/secrets?env=prod&values=true",
      `/projects/${project.id}/environments`,
    ]) {
      expect((await reader("GET", url)).status, url).toBe(200);
    }
    const changes: [string, string, object?][] = [
      ["POST", "/secrets", { env: "dev", key: "NEW", value: "x" }],
      ["PATCH", `/secrets/${dev}`, { value: "x" }],
      ["POST", `/secrets/${dev}/rollback`, { version: 1 }],
      ["DELETE", `/secrets/${dev}`],
      ["POST", "/folders", { env: "dev", name: "x" }],
      ["POST", "/imports", { env: "staging", sourceEnv: "prod" }],
      ["DELETE", `/imports/${body.import.id}`],
    ];
    for (const [method, url, payload] of changes) {
      expect((await reader(method, url, payload)).status, `${method} ${url}`).toBe(403);
    }
    expect((await api("GET", `/secrets/${dev}`)).body.secret).toMatchObject({ version: 1 });
  });

  it("a dev token can work in dev and can't reach prod in any way", async () => {
    const { as, api, dev, prod, project } = await setup();
    const { body } = await api("POST", "/imports", { env: "prod", sourceEnv: "staging" });
    const developer = await as({ access: "write", env: "dev" });
    expect((await developer("PATCH", `/secrets/${dev}`, { value: "new" })).status).toBe(200);

    const attempts: [string, string, number, object?][] = [
      ["GET", "/secrets?env=prod", 403],
      ["POST", "/secrets", 403, { env: "prod", key: "X", value: "x" }],
      ["POST", "/folders", 403, { env: "prod", name: "x" }],
      ["POST", "/imports", 403, { env: "dev", sourceEnv: "prod" }],
      ["POST", "/imports", 403, { env: "prod", sourceEnv: "dev" }],
      // An id from another environment looks like it doesn't exist.
      ["GET", `/secrets/${prod}`, 404],
      ["GET", `/secrets/${prod}/versions?values=true`, 404],
      ["PATCH", `/secrets/${prod}`, 404, { value: "x" }],
      ["POST", `/secrets/${prod}/rollback`, 404, { version: 1 }],
      ["DELETE", `/secrets/${prod}`, 404],
      ["DELETE", `/imports/${body.import.id}`, 404],
    ];
    for (const [method, url, status, payload] of attempts) {
      const result = await developer(method, url, payload);
      expect(result.status, `${method} ${url}`).toBe(status);
      expect(JSON.stringify(result.body)).not.toContain("prod-value");
    }
    const { environments } = (await developer("GET", `/projects/${project.id}/environments`)).body;
    expect(environments.map((e: { slug: string }) => e.slug)).toEqual(["dev"]);
  });

  it("a dev token doesn't get prod secrets through an import, and is told so", async () => {
    const { as, api } = await setup();
    await api("POST", "/secrets", { env: "prod", key: "ONLY_PROD", value: "prod-value" });
    await api("POST", "/imports", { env: "dev", sourceEnv: "prod" });
    const url = "/secrets?env=dev&values=true";

    const limited = (await (await as({ access: "read", env: "dev" }))("GET", url)).body;
    expect(limited.secrets.map((s: { key: string }) => s.key)).toEqual(["KEY"]);
    expect(JSON.stringify(limited)).not.toContain("ONLY_PROD");
    expect(limited.imports).toMatchObject([{ hidden: true, source: { env: "prod", path: "/" } }]);

    const full = (await (await as({ access: "read" }))("GET", url)).body;
    expect(full.secrets).toHaveLength(2);
    expect(full.imports).toMatchObject([{ hidden: false }]);
  });

  it("only an owner can manage tokens", async () => {
    const { as, api } = await setup();
    const { id } = (await listTokens(api))[0]!;
    for (const limits of [{ access: "write" }, { access: "write", env: "dev" }] as Limits[]) {
      const writer = await as(limits);
      expect((await writer("GET", "/tokens")).status).toBe(403);
      const create = await writer("POST", "/tokens", { name: "sneaky", access: "owner" });
      expect(create.status).toBe(403);
      expect((await writer("DELETE", `/tokens/${id}`)).status).toBe(403);
    }
  });

  it("a cancelled token stops working at once", async () => {
    const { as, api } = await setup();
    const reader = await as({ access: "read" });
    expect((await reader("GET", "/secrets?env=dev")).status).toBe(200);
    const { id } = (await listTokens(api)).find((t) => t.name === "t1")!;
    const other = await newProject();
    expect((await other.api("DELETE", `/tokens/${id}`)).status).toBe(404);
    expect((await api("DELETE", `/tokens/${id}`)).status).toBe(204);
    expect((await reader("GET", "/secrets?env=dev")).status).toBe(401);
  });

  it("always keeps one owner, even when two cancel each other at once", async () => {
    const { api } = await newProject();
    expect((await api("DELETE", `/tokens/${(await listTokens(api))[0]!.id}`)).status).toBe(409);

    const { body } = await api("POST", "/tokens", { name: "Second", access: "owner" });
    const [first, second] = await listTokens(api);
    const results = await Promise.all([
      api("DELETE", `/tokens/${second!.id}`),
      call("DELETE", `/tokens/${first!.id}`, body.token),
    ]);
    // The loser gets a 409, or a 401 if its own token was already gone.
    expect(results.filter((r) => r.status === 204)).toHaveLength(1);
  });

  it("gives clear errors and stores only the hash", async () => {
    const { api, project } = await newProject();
    const create = (body: object) => api("POST", "/tokens", body);
    const { body } = await create({ name: "CI", access: "read" });
    expect((await create({ name: "CI", access: "read" })).status).toBe(409);
    expect((await create({ name: "x" })).status).toBe(400);
    expect((await create({ name: "x", access: "god" })).status).toBe(400);
    expect((await create({ name: "x", access: "owner", env: "dev" })).status).toBe(400);
    expect((await create({ name: "x", access: "read", env: "nope" })).status).toBe(404);
    const rows = await db("api_tokens").where({ project_id: project.id });
    expect(JSON.stringify(rows)).not.toContain(body.token);
    expect(JSON.stringify(await listTokens(api))).not.toContain("hash");
  });
});
