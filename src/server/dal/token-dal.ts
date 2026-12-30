import type { Db, Tx } from "../db/connection.js";

export type Access = "read" | "write" | "owner";

export type Token = {
  id: string;
  project_id: string;
  name: string;
  access: Access;
  environment_id: string | null;
  environment_slug: string | null;
  created_at: Date;
};

type NewToken = {
  projectId: string;
  name: string;
  access: Access;
  environmentId: string | null;
  tokenHash: Buffer;
};

export const tokenDALFactory = (db: Db) => {
  // Leaves out the hash, since nothing outside this file needs it.
  const tokens = (tx?: Tx) =>
    (tx ?? db)("api_tokens")
      .leftJoin("environments", "environments.id", "api_tokens.environment_id")
      .select(
        "api_tokens.id",
        "api_tokens.project_id",
        "api_tokens.name",
        "api_tokens.access",
        "api_tokens.environment_id",
        "environments.slug as environment_slug",
        "api_tokens.created_at",
      );

  return {
    async create(data: NewToken, tx?: Tx) {
      await (tx ?? db)("api_tokens").insert({
        project_id: data.projectId,
        name: data.name,
        access: data.access,
        environment_id: data.environmentId,
        token_hash: data.tokenHash,
      });
    },

    findByHash(tokenHash: Buffer): Promise<Token | undefined> {
      return tokens().where({ token_hash: tokenHash }).first();
    },

    listByProject(projectId: string, tx?: Tx): Promise<Token[]> {
      return tokens(tx)
        .where({ "api_tokens.project_id": projectId })
        .orderBy(["api_tokens.created_at", "api_tokens.name"]);
    },

    async delete(id: string, tx: Tx) {
      await tx("api_tokens").where({ id }).delete();
    },
  };
};

export type TokenDAL = ReturnType<typeof tokenDALFactory>;
