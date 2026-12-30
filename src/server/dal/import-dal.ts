import type { Knex } from "knex";
import type { Db, Tx } from "../db/connection.js";

export type SecretImport = {
  id: string;
  destination_folder_id: string;
  source_folder_id: string;
  position: number;
  created_at: Date;
};

export const importDALFactory = (db: Db) => ({
  async findLastPosition(destinationFolderId: string, tx: Tx): Promise<number> {
    const row = await tx("secret_imports")
      .where({ destination_folder_id: destinationFolderId })
      .max("position as last")
      .first();
    return row?.last ?? 0;
  },

  async create(
    data: { destinationFolderId: string; sourceFolderId: string; position: number },
    tx: Tx,
  ): Promise<SecretImport> {
    const [created] = await tx("secret_imports")
      .insert({
        destination_folder_id: data.destinationFolderId,
        source_folder_id: data.sourceFolderId,
        position: data.position,
      })
      .returning("*");
    return created;
  },

  listByDestination(destinationFolderId: string): Promise<SecretImport[]> {
    return db("secret_imports")
      .where({ destination_folder_id: destinationFolderId })
      .orderBy("position");
  },

  async delete(id: string, projectId: string): Promise<boolean> {
    const ownFolders: Knex.QueryBuilder = db("folders")
      .join("environments", "environments.id", "folders.environment_id")
      .where("environments.project_id", projectId)
      .select("folders.id");
    const deleted = await db("secret_imports")
      .where({ id })
      .whereIn("destination_folder_id", ownFolders)
      .delete();
    return deleted > 0;
  },
});

export type ImportDAL = ReturnType<typeof importDALFactory>;
