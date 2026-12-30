import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/server/db/connection.js";
import { TEST_DATABASE_URL } from "./test-db.js";

const db = createDb(TEST_DATABASE_URL);
afterAll(() => db.destroy());

// These insert straight into the tables: the database must hold the rules by itself.
const insert = async (table: string, row: object): Promise<string> => {
  const [created] = await db(table).insert(row).returning("id");
  return created.id;
};
const bytes = () => randomBytes(8);
const newProject = () => ({
  name: "p",
  slug: randomUUID(),
  key_ciphertext: bytes(),
  key_iv: bytes(),
  key_auth_tag: bytes(),
});

describe("rules the database enforces", () => {
  let project: string, dev: string, prod: string, root: string, a: string, b: string;

  beforeAll(async () => {
    project = await insert("projects", newProject());
    const env = (slug: string) =>
      insert("environments", { project_id: project, name: slug, slug, position: 1 });
    dev = await env("dev");
    prod = await env("prod");
    root = await insert("folders", { environment_id: dev, name: "/" });
    a = await insert("folders", { environment_id: dev, parent_id: root, name: "a" });
    b = await insert("folders", { environment_id: dev, parent_id: root, name: "b" });
  });

  it("project slugs are unique", async () => {
    const row = newProject();
    await insert("projects", row);
    await expect(insert("projects", row)).rejects.toThrow("projects_slug_unique");
  });

  it("environment slugs are unique within a project", () =>
    expect(
      insert("environments", { project_id: project, name: "x", slug: "dev", position: 1 }),
    ).rejects.toThrow("environments_project_slug_unique"));

  it("an environment has only one root folder", () =>
    expect(insert("folders", { environment_id: dev, name: "/" })).rejects.toThrow(
      "folders_one_root_unique",
    ));

  it("a folder without a parent must be the root", () =>
    expect(insert("folders", { environment_id: prod, name: "x" })).rejects.toThrow(
      "folders_only_root_is_slash",
    ));

  it("folder names are unique within a parent, but not across parents", async () => {
    const row = { environment_id: dev, parent_id: root, name: "a" };
    await expect(insert("folders", row)).rejects.toThrow("folders_parent_name_unique");
    await insert("folders", { ...row, parent_id: b });
  });

  it("a parent folder must be in the same environment", () =>
    expect(
      insert("folders", { environment_id: prod, parent_id: root, name: "x" }),
    ).rejects.toThrow("folders_parent_same_environment_fk"));

  it("secret keys and version numbers are unique", async () => {
    const secret = await insert("secrets", { folder_id: a, key: "K" });
    await expect(insert("secrets", { folder_id: a, key: "K" })).rejects.toThrow(
      "secrets_folder_key_unique",
    );
    const version = {
      secret_id: secret,
      version: 1,
      ciphertext: bytes(),
      iv: bytes(),
      auth_tag: bytes(),
    };
    await insert("secret_versions", version);
    await expect(insert("secret_versions", version)).rejects.toThrow(
      "secret_versions_secret_version_unique",
    );
  });

  it("imports have a unique position, a unique source, and never import themselves", async () => {
    const row = (source: string, position: number) => ({
      destination_folder_id: a,
      source_folder_id: source,
      position,
    });
    await insert("secret_imports", row(b, 1));
    await expect(insert("secret_imports", row(root, 1))).rejects.toThrow(
      "secret_imports_position_unique",
    );
    await expect(insert("secret_imports", row(b, 2))).rejects.toThrow(
      "secret_imports_source_unique",
    );
    await expect(insert("secret_imports", row(a, 3))).rejects.toThrow("secret_imports_not_self");
  });
});
