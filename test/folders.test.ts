import { describe, expect, it } from "vitest";
import { startApp } from "./helpers.js";

const { newProject } = startApp();

describe("folders", () => {
  it("can be nested", async () => {
    const { api } = await newProject();
    expect((await api("POST", "/folders", { env: "dev", name: "api" })).status).toBe(201);
    const nested = { env: "dev", path: "/api", name: "payments" };
    expect((await api("POST", "/folders", nested)).status).toBe(201);
  });

  it("can't share a name in the same place, even when created at the same time", async () => {
    const { api } = await newProject();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api("POST", "/folders", { env: "dev", name: "api" })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect((await api("POST", "/folders", { env: "prod", name: "api" })).status).toBe(201);
  });

  it("gives clear errors for a missing place or a bad name", async () => {
    const { api } = await newProject();
    const missing = await api("POST", "/folders", { env: "dev", path: "/nope", name: "x" });
    expect(missing).toMatchObject({ status: 404, body: { error: "NOT_FOUND" } });
    expect((await api("POST", "/folders", { env: "nope", name: "x" })).status).toBe(404);
    expect((await api("POST", "/folders", { env: "dev", name: "a/b" })).status).toBe(400);
    expect((await api("POST", "/folders", { env: "dev", name: "/" })).status).toBe(400);
  });
});
