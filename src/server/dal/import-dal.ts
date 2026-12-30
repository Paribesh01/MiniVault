import type { Db, Tx } from "../db/connection.js";
import { foldersInScope, type Scope } from "./scope.js";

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

  async delete(id: string, scope: Scope, tx: Tx): Promise<SecretImport | undefined> {
    const [deleted] = await tx("secret_imports")
      .where({ id })
      .whereIn("destination_folder_id", foldersInScope(db, scope))
      .delete()
      .returning("*");
    return deleted;
  },
});

export type ImportDAL = ReturnType<typeof importDALFactory>;
