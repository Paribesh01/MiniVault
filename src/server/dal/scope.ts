import type { Knex } from "knex";
import type { Db } from "../db/connection.js";

// The part of the database a token may touch. No environment means all of them.
export type Scope = { projectId: string; environmentId: string | null };

// Queries that take an id also use this, so an id from another project or
// environment simply isn't found.
export const foldersInScope = (db: Db, scope: Scope): Knex.QueryBuilder => {
  const query = db("folders")
    .join("environments", "environments.id", "folders.environment_id")
    .where("environments.project_id", scope.projectId)
    .select("folders.id");
  return scope.environmentId ? query.where("environments.id", scope.environmentId) : query;
};
