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

  async create(
    data: { environmentId: string; parentId: string; name: string },
    tx: Tx,
  ): Promise<Folder> {
    const [folder] = await tx("folders")
      .insert({ environment_id: data.environmentId, parent_id: data.parentId, name: data.name })
      .returning("*");
    return folder;
  },

  findRoot(environmentId: string): Promise<Folder | undefined> {
    return db("folders").where({ environment_id: environmentId, parent_id: null }).first();
  },

  // Makes other transactions that lock this folder wait until this one ends.
  // NO KEY UPDATE, because plain FOR UPDATE also blocks the foreign key checks of
  // rows that point at this folder. Two folders importing each other would deadlock.
  async lock(id: string, tx: Tx): Promise<boolean> {
    return (await tx("folders").where({ id }).forNoKeyUpdate().first("id")) !== undefined;
  },

  // Where each folder lives, such as { env: "dev", path: "/api/payments" }.
  async findLocations(ids: string[], tx?: Tx): Promise<Map<string, { env: string; path: string }>> {
    const { rows } = await (tx ?? db).raw(
      `WITH RECURSIVE walk AS (
         SELECT id AS start_id, environment_id, parent_id, '' AS path, name
         FROM folders WHERE id = ANY(?)
         UNION ALL
         SELECT walk.start_id, walk.environment_id, parent.parent_id,
                '/' || walk.name || walk.path, parent.name
         FROM walk JOIN folders parent ON parent.id = walk.parent_id
       )
       SELECT walk.start_id AS id, environments.slug AS env,
              COALESCE(NULLIF(walk.path, ''), '/') AS path
       FROM walk JOIN environments ON environments.id = walk.environment_id
       WHERE walk.parent_id IS NULL`,
      [ids],
    );
    return new Map(
      rows.map((r: { id: string; env: string; path: string }) => [
        r.id,
        { env: r.env, path: r.path },
      ]),
    );
  },

  findChild(parentId: string, name: string): Promise<Folder | undefined> {
    return db("folders").where({ parent_id: parentId, name }).first();
  },
});

export type FolderDAL = ReturnType<typeof folderDALFactory>;
