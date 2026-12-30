import type { Db, Tx } from "../db/connection.js";

export type Environment = {
  id: string;
  project_id: string;
  name: string;
  slug: string;
  position: number;
};

export const environmentDALFactory = (db: Db) => ({
  createMany(rows: Omit<Environment, "id">[], tx: Tx): Promise<Environment[]> {
    return tx("environments").insert(rows).returning("*");
  },

  findBySlug(projectId: string, slug: string): Promise<Environment | undefined> {
    return db("environments").where({ project_id: projectId, slug }).first();
  },

  listByProject(projectId: string): Promise<Environment[]> {
    return db("environments").where({ project_id: projectId }).orderBy("position");
  },
});

export type EnvironmentDAL = ReturnType<typeof environmentDALFactory>;
