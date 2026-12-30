import { describe, expect, it } from "vitest";
import { startApp } from "./helpers.js";

const { app, db, logs, newProject } = startApp();
type Api = Awaited<ReturnType<typeof newProject>>["api"];

const PLAINTEXT = "postgres://admin:hunter2@db/app";

const createSecret = async (api: Api, key = "DATABASE_URL", value = PLAINTEXT) =>
  (await api("POST", "/secrets", { env: "dev", key, value })).body.secret as { id: string };

describe("secrets", () => {
  it("can be created, read, updated and deleted", async () => {
    const { api } = await newProject();
    const { id } = await createSecret(api);
    expect((await api("GET", `/secrets/${id}`)).body.secret).toMatchObject({
      key: "DATABASE_URL",
      value: PLAINTEXT,
      version: 1,
    });
    expect((await api("PATCH", `/secrets/${id}`, { value: "new" })).status).toBe(200);
    expect((await api("GET", `/secrets/${id}`)).body.secret).toMatchObject({
      value: "new",
      version: 2,
    });
    expect((await api("DELETE", `/secrets/${id}`)).status).toBe(204);
    expect((await api("GET", `/secrets/${id}`)).status).toBe(404);
    expect((await api("DELETE", `/secrets/${id}`)).status).toBe(404);
  });

  it("only lists values when asked", async () => {
    const { api } = await newProject();
    await createSecret(api);
    const hidden = await api("GET", "/secrets?env=dev&path=/");
    expect(hidden.body.secrets[0]).toMatchObject({ key: "DATABASE_URL", version: 1 });
    expect(JSON.stringify(hidden.body)).not.toContain("hunter2");
    const shown = await api("GET", "/secrets?env=dev&path=/&values=true");
    expect(shown.body.secrets[0].value).toBe(PLAINTEXT);
  });

  it("never stores or logs a value as plain text", async () => {
    const { api } = await newProject();
    const { id } = await createSecret(api);
    await api("GET", `/secrets/${id}`);
    await api("POST", "/secrets", { env: "dev", key: "DATABASE_URL", value: PLAINTEXT });
    await api("POST", "/secrets", { env: "dev", key: "bad key", value: PLAINTEXT });
    await app.inject({
      method: "POST",
      url: "/secrets",
      headers: { "content-type": "application/json" },
      payload: `{"value": ${PLAINTEXT}`,
    });

    for (const table of ["secrets", "secret_versions"]) {
      const { rows } = await db.raw("SELECT t::text AS row FROM ?? t", [table]);
      const stored = rows.map((r: { row: string }) => r.row).join();
      expect(stored).not.toContain("hunter2");
      expect(stored).not.toContain(Buffer.from("hunter2").toString("hex"));
    }
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join("")).not.toContain("hunter2");
  });

  it.each(["ciphertext", "iv", "auth_tag"])(
    "fails with a clear error when one stored byte of %s changes",
    async (column) => {
      const { api } = await newProject();
      const { id } = await createSecret(api);
      await db("secret_versions")
        .where({ secret_id: id })
        .update({ [column]: db.raw("set_byte(??, 0, get_byte(??, 0) # 1)", [column, column]) });

      for (const url of [`/secrets/${id}`, "/secrets?env=dev&values=true"]) {
        const { status, body } = await api("GET", url);
        expect(status).toBe(500);
        expect(body.error).toBe("DECRYPTION_FAILED");
        expect(body.message).toContain("the data was changed");
      }
    },
  );

  it("encrypts the same value differently in two projects", async () => {
    const [one, two] = [await newProject(), await newProject()];
    const ids = [(await createSecret(one.api)).id, (await createSecret(two.api)).id];
    const rows = await db("secret_versions").whereIn("secret_id", ids);
    expect(rows[0].ciphertext.equals(rows[1].ciphertext)).toBe(false);
  });

  it("can't be reached with another project's token", async () => {
    const { id } = await createSecret((await newProject()).api);
    const other = await newProject();
    expect((await other.api("GET", `/secrets/${id}`)).status).toBe(404);
    expect((await other.api("PATCH", `/secrets/${id}`, { value: "x" })).status).toBe(404);
    expect((await other.api("DELETE", `/secrets/${id}`)).status).toBe(404);
  });

  it("gives a 4xx for bad input", async () => {
    const { api } = await newProject();
    await createSecret(api);
    const again = await api("POST", "/secrets", { env: "dev", key: "DATABASE_URL", value: "x" });
    expect(again.status).toBe(409);
    expect((await api("POST", "/secrets", { env: "dev", key: "1A", value: "" })).status).toBe(400);
    expect((await api("POST", "/secrets", { env: "dev", key: "A" })).status).toBe(400);
    expect((await api("POST", "/secrets", { env: "dev", key: "A", value: "\0" })).status).toBe(400);
    expect((await api("GET", "/secrets/not-a-uuid")).status).toBe(400);
    expect((await api("GET", "/secrets?env=dev&path=nope")).status).toBe(400);
    expect((await api("GET", "/secrets?env=dev&path=/nope")).status).toBe(404);
  });
});
