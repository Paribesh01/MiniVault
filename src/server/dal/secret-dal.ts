import type { Knex } from "knex";
import type { Db, Tx } from "../db/connection.js";
import type { Encrypted } from "../lib/crypto.js";

export type Secret = {
  id: string;
  folder_id: string;
  key: string;
  current_version: number;
  created_at: Date;
  updated_at: Date;
};

// A secret joined with the encrypted value of its current version.
export type SecretWithValue = Secret & { ciphertext: Buffer; iv: Buffer; auth_tag: Buffer };

export const secretDALFactory = (db: Db) => {
  // Ownership is part of the query, so a token can't reach another project's secret.
  const inProject = (projectId: string) => (query: Knex.QueryBuilder) =>
    query.whereIn(
      "secrets.folder_id",
      db("folders")
        .join("environments", "environments.id", "folders.environment_id")
        .where("environments.project_id", projectId)
        .select("folders.id"),
    );

  const withCurrentValue = () =>
    db("secrets")
      .join("secret_versions", (join) =>
        join
          .on("secret_versions.secret_id", "secrets.id")
          .andOn("secret_versions.version", "secrets.current_version"),
      )
      .select(
        "secrets.*",
        "secret_versions.ciphertext",
        "secret_versions.iv",
        "secret_versions.auth_tag",
      );

  return {
    async create(data: { folderId: string; key: string }, tx: Tx): Promise<Secret> {
      const [secret] = await tx("secrets")
        .insert({ folder_id: data.folderId, key: data.key })
        .returning("*");
      return secret;
    },

    find(id: string, projectId: string): Promise<SecretWithValue | undefined> {
      return withCurrentValue().where("secrets.id", id).modify(inProject(projectId)).first();
    },

    listByFolders(folderIds: string[]): Promise<SecretWithValue[]> {
      return withCurrentValue().whereIn("secrets.folder_id", folderIds).orderBy("secrets.key");
    },

    // Adds 1 in a single statement. Postgres locks the row until the transaction
    // ends, so two updates at once can never get the same version number.
    async bumpVersion(id: string, projectId: string, tx: Tx): Promise<Secret | undefined> {
      const [secret] = await tx("secrets")
        .where("secrets.id", id)
        .modify(inProject(projectId))
        .update({ current_version: tx.raw("current_version + 1"), updated_at: tx.fn.now() })
        .returning("*");
      return secret;
    },

    async delete(id: string, projectId: string): Promise<boolean> {
      return (await db("secrets").where({ id }).modify(inProject(projectId)).delete()) > 0;
    },
  };
};

export type SecretDAL = ReturnType<typeof secretDALFactory>;

export type SecretVersion = {
  id: string;
  secret_id: string;
  version: number;
  ciphertext: Buffer;
  iv: Buffer;
  auth_tag: Buffer;
  created_at: Date;
};

export const secretVersionDALFactory = (db: Db) => ({
  list(secretId: string): Promise<SecretVersion[]> {
    return db("secret_versions").where({ secret_id: secretId }).orderBy("version", "desc");
  },

  find(secretId: string, version: number, tx: Tx): Promise<SecretVersion | undefined> {
    return tx("secret_versions").where({ secret_id: secretId, version }).first();
  },

  async create(data: { secretId: string; version: number; value: Encrypted }, tx: Tx) {
    await tx("secret_versions").insert({
      secret_id: data.secretId,
      version: data.version,
      ciphertext: data.value.ciphertext,
      iv: data.value.iv,
      auth_tag: data.value.authTag,
    });
  },
});

export type SecretVersionDAL = ReturnType<typeof secretVersionDALFactory>;
