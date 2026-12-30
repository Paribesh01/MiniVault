import { describe, expect, it } from "vitest";
import { startApp } from "./helpers.js";

const { db, call, newProject } = startApp();

type Event = { id: string; token: string; action: string; keys: string[]; detail: string | null };

const setup = async () => {
  const project = await newProject();
  const { api } = project;
  const events = async (query = ""): Promise<Event[]> =>
    (await api("GET", `/audit${query}`)).body.events;
  const actions = async () => (await events()).map((e) => e.action).reverse();
  const created = await api("POST", "/secrets", { env: "dev", key: "KEY", value: "hunter2" });
  return { ...project, events, actions, url: `/secrets/${created.body.secret.id}` };
};

describe("the record of who did what", () => {
  it("holds every change and every read of a value, but never a value", async () => {
    const { api, actions, url, project } = await setup();
    await api("GET", url);
    await api("GET", `${url}/versions?values=true`);
    await api("PATCH", url, { value: "hunter2-new" });
    await api("POST", `${url}/rollback`, { version: 1 });
    await api("POST", "/folders", { env: "dev", name: "app" });
    const added = await api("POST", "/imports", { env: "dev", path: "/app", sourceEnv: "dev" });
    await api("DELETE", `/imports/${added.body.import.id}`);
    await api("POST", "/tokens", { name: "CI", access: "read" });
    const { tokens } = (await api("GET", "/tokens")).body;
    await api("DELETE", `/tokens/${tokens[1].id}`);
    await api("DELETE", url);

    expect(await actions()).toEqual([
      "project.create",
      "secret.create",
      "secret.read",
      "secret.read_versions",
      "secret.update",
      "secret.rollback",
      "folder.create",
      "import.create",
      "import.delete",
      "token.create",
      "token.cancel",
      "secret.delete",
    ]);
    const rows = await db("audit_events").where({ project_id: project.id });
    expect(JSON.stringify(rows)).not.toContain("hunter2");
  });

  it("names the token, the place and the secrets, also for imported ones", async () => {
    const { api, events } = await setup();
    await api("POST", "/secrets", { env: "prod", key: "SHARED", value: "x" });
    await api("POST", "/imports", { env: "dev", sourceEnv: "prod" });
    const { token } = (await api("POST", "/tokens", { name: "Live app", access: "read" })).body;
    await call("GET", "/secrets?env=dev&values=true", token);
    expect((await events()).slice(0, 2)).toMatchObject([
      { token: "Live app", action: "secret.read", env: "dev", path: "/", keys: ["KEY"] },
      { token: "Live app", action: "secret.read", env: "prod", path: "/", keys: ["SHARED"] },
    ]);
  });

  it("ignores looking at names only, and anything that failed", async () => {
    const { api, actions, url } = await setup();
    const before = await actions();
    await api("GET", "/secrets?env=dev");
    await api("GET", `${url}/versions`);
    await api("POST", `${url}/rollback`, { version: 9 });
    await api("POST", "/secrets", { env: "dev", key: "KEY", value: "x" });
    expect(await actions()).toEqual(before);
  });

  it("gives out no value and saves no change when recording fails", async () => {
    const { api, url, project } = await setup();
    const name = `block_${project.id.replaceAll("-", "")}`;
    await db.raw(`ALTER TABLE audit_events ADD CONSTRAINT ${name}
      CHECK (project_id <> '${project.id}') NOT VALID`);
    try {
      const read = await api("GET", url);
      expect(read.status).toBe(500);
      expect(JSON.stringify(read.body)).not.toContain("hunter2");
      expect((await api("PATCH", url, { value: "new" })).status).toBe(500);
      expect((await api("DELETE", url)).status).toBe(500);
    } finally {
      await db.raw(`ALTER TABLE audit_events DROP CONSTRAINT ${name}`);
    }
    expect((await api("GET", url)).body.secret).toMatchObject({ version: 1, value: "hunter2" });
  });

  it("can be filtered by secret and read page by page", async () => {
    const { api, events, url } = await setup();
    await api("POST", "/secrets", { env: "dev", key: "OTHER", value: "x" });
    await api("GET", url);
    expect((await events("?key=KEY")).map((e) => e.action)).toEqual(["secret.read", "secret.create"]);
    const all = await events();
    const first = await events("?limit=2");
    const rest = await events(`?limit=50&before=${first[1]!.id}`);
    expect([...first, ...rest]).toEqual(all);
    expect((await api("GET", "/audit?limit=0")).status).toBe(400);
    expect((await api("GET", "/audit?before=x")).status).toBe(400);
  });

  it("is only for owners, and only for their own project", async () => {
    const { api } = await setup();
    const { token } = (await api("POST", "/tokens", { name: "w", access: "write" })).body;
    expect((await call("GET", "/audit", token)).status).toBe(403);
    const other = await newProject();
    expect((await other.api("GET", "/audit")).body.events).toHaveLength(1);
  });
});
