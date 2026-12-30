import type { Db, Tx } from "../db/connection.js";

export const tokenDALFactory = (db: Db) => ({
  async create(data: { projectId: string; tokenHash: Buffer }, tx: Tx) {
    await tx("api_tokens").insert({ project_id: data.projectId, token_hash: data.tokenHash });
  },

  async findProjectId(tokenHash: Buffer): Promise<string | undefined> {
    const row = await db("api_tokens").where({ token_hash: tokenHash }).first("project_id");
    return row?.project_id;
  },
});

export type TokenDAL = ReturnType<typeof tokenDALFactory>;
