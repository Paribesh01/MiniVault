import type { Db, Tx } from "../db/connection.js";

export type Folder = {
  id: string;
  environment_id: string;
  parent_id: string | null;
  name: string;
  created_at: Date;
};

export const folderDALFactory = (db: Db) => ({
  async createRoots(environmentIds: string[], tx: Tx) {
    await tx("folders").insert(environmentIds.map((id) => ({ environment_id: id, name: "/" })));
  },

  async create(data: { environmentId: string; parentId: string; name: string }): Promise<Folder> {
    const [folder] = await db("folders")
      .insert({ environment_id: data.environmentId, parent_id: data.parentId, name: data.name })
      .returning("*");
    return folder;
  },

  findRoot(environmentId: string): Promise<Folder | undefined> {
    return db("folders").where({ environment_id: environmentId, parent_id: null }).first();
  },

  findChild(parentId: string, name: string): Promise<Folder | undefined> {
    return db("folders").where({ parent_id: parentId, name }).first();
  },
});

export type FolderDAL = ReturnType<typeof folderDALFactory>;
