import { describe, expect, it } from "vitest";
import { startApp } from "./helpers.js";

const { db, newProject } = startApp();

// Makes a secret with the values v1, v2 and v3.
const secretWithHistory = async () => {
  const { api } = await newProject();
  const created = await api("POST", "/secrets", { env: "dev", key: "KEY", value: "v1" });
  const url = `/secrets/${created.body.secret.id}`;
  await api("PATCH", url, { value: "v2" });
  await api("PATCH", url, { value: "v3" });
  const history = async () =>
    (await api("GET", `${url}/versions?values=true`)).body.versions.map(
      (v: { version: number; value: string }) => `${v.version}:${v.value}`,
    );
  return { api, url, history, id: created.body.secret.id as string };
};

describe("versions", () => {
  it("keeps every old version", async () => {
    const { api, url, history } = await secretWithHistory();
    expect(await history()).toEqual(["3:v3", "2:v2", "1:v1"]);
    const hidden = await api("GET", `${url}/versions`);
    expect(hidden.body.versions[0]).not.toHaveProperty("value");
  });

  it("rolls back by adding a new version with the old value", async () => {
    const { api, url, history } = await secretWithHistory();
    const rolledBack = await api("POST", `${url}/rollback`, { version: 2 });
    expect(rolledBack.body.secret.version).toBe(4);
    expect(await history()).toEqual(["4:v2", "3:v3", "2:v2", "1:v1"]);
    expect((await api("GET", url)).body.secret.value).toBe("v2");
  });

  it("does not reuse an IV when rolling back", async () => {
    const { api, url, id } = await secretWithHistory();
    await api("POST", `${url}/rollback`, { version: 2 });
    const rows = await db("secret_versions").where({ secret_id: id });
    expect(new Set(rows.map((r) => r.iv.toString("hex"))).size).toBe(4);
  });

  it("changes nothing when the version doesn't exist", async () => {
    const { api, url, history } = await secretWithHistory();
    expect((await api("POST", `${url}/rollback`, { version: 9 })).status).toBe(404);
    expect((await api("POST", `${url}/rollback`, { version: 0 })).status).toBe(400);
    expect((await api("GET", url)).body.secret).toMatchObject({ version: 3, value: "v3" });
    expect(await history()).toHaveLength(3);
  });

  it("numbers 20 updates at the same time without gaps or clashes", async () => {
    const { api, url, history } = await secretWithHistory();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => api("PATCH", url, { value: `x${i}` })),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    const numbers = (await history()).map((v: string) => Number(v.split(":")[0]));
    expect(numbers).toEqual(Array.from({ length: 23 }, (_, i) => 23 - i));
  });

  it("belongs to one project only", async () => {
    const { url } = await secretWithHistory();
    const other = await newProject();
    expect((await other.api("GET", `${url}/versions`)).status).toBe(404);
    expect((await other.api("POST", `${url}/rollback`, { version: 1 })).status).toBe(404);
  });
});
