import { describe, expect, it } from "vitest";
import { startApp } from "./helpers.js";

const { newProject } = startApp();

// A project whose dev environment has the given folders, each with the given secrets.
const setup = async (folders: Record<string, Record<string, string>>) => {
  const project = await newProject();
  const { api } = project;
  for (const [name, secrets] of Object.entries(folders)) {
    await api("POST", "/folders", { env: "dev", name });
    for (const [key, value] of Object.entries(secrets)) {
      await api("POST", "/secrets", { env: "dev", path: `/${name}`, key, value });
    }
  }
  const addImport = (to: string, from: string) =>
    api("POST", "/imports", { env: "dev", path: to, sourceEnv: "dev", sourcePath: from });
  const read = async (path: string) => {
    const { body } = await api("GET", `/secrets?env=dev&path=${path}&values=true`);
    return Object.fromEntries(
      body.secrets.map((s: { key: string; value: string }) => [s.key, s.value]),
    );
  };
  return { ...project, addImport, read };
};

describe("imports", () => {
  it("brings in all secrets and says where they came from", async () => {
    const { api, addImport, read } = await setup({ app: { A: "app" }, shared: { B: "shared" } });
    expect((await addImport("/app", "/shared")).body.import.position).toBe(1);
    expect(await read("/app")).toEqual({ A: "app", B: "shared" });
    const { body } = await api("GET", "/secrets?env=dev&path=/app");
    expect(body.secrets[0].importedFrom).toBeNull();
    expect(body.secrets[1].importedFrom).toEqual({ env: "dev", path: "/shared" });
    expect(body.imports).toMatchObject([{ position: 1, source: { env: "dev", path: "/shared" } }]);
  });

  it("lets the folder's own secret win", async () => {
    const { addImport, read } = await setup({ app: { K: "own" }, shared: { K: "imported" } });
    await addImport("/app", "/shared");
    expect(await read("/app")).toEqual({ K: "own" });
  });

  it("lets the import lower in the list win", async () => {
    const { addImport, read } = await setup({ app: {}, z: { K: "first" }, a: { K: "second" } });
    await addImport("/app", "/z");
    await addImport("/app", "/a");
    expect(await read("/app")).toEqual({ K: "second" });
  });

  it("goes one level deep", async () => {
    const { addImport, read } = await setup({ a: { A: "1" }, b: { B: "1" }, c: { C: "1" } });
    await addImport("/a", "/b");
    await addImport("/b", "/c");
    expect(await read("/a")).toEqual({ A: "1", B: "1" });
  });

  it("works across environments", async () => {
    const { api, read } = await newProject().then(async (p) => ({
      ...p,
      read: async () => (await p.api("GET", "/secrets?env=dev&values=true")).body.secrets,
    }));
    await api("POST", "/secrets", { env: "prod", key: "K", value: "prod" });
    await api("POST", "/imports", { env: "dev", sourceEnv: "prod" });
    expect(await read()).toMatchObject([{ key: "K", value: "prod" }]);
  });

  it("rejects importing itself, a duplicate or a missing folder", async () => {
    const { addImport } = await setup({ a: {}, b: {} });
    expect((await addImport("/a", "/a")).status).toBe(400);
    expect((await addImport("/a", "/b")).status).toBe(201);
    expect((await addImport("/a", "/b")).status).toBe(409);
    expect((await addImport("/a", "/nope")).status).toBe(404);
  });

  it("can be removed, but only by its own project", async () => {
    const { api, addImport, read } = await setup({ a: {}, b: { B: "1" } });
    const { id } = (await addImport("/a", "/b")).body.import;
    const other = await newProject();
    expect((await other.api("DELETE", `/imports/${id}`)).status).toBe(404);
    expect((await api("DELETE", `/imports/${id}`)).status).toBe(204);
    expect(await read("/a")).toEqual({});
  });
});
