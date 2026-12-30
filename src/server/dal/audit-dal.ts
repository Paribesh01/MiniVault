import type { Db, Tx } from "../db/connection.js";

export type AuditEvent = {
  id: string; // a bigint, which Postgres sends as text
  project_id: string;
  token_name: string;
  action: string;
  env: string | null;
  path: string | null;
  keys: string[];
  detail: string | null;
  created_at: Date;
};

export const auditDALFactory = (db: Db) => ({
  async create(event: Omit<AuditEvent, "id" | "created_at">, tx?: Tx) {
    await (tx ?? db)("audit_events").insert(event);
  },

  // Newest first. "before" continues from the last event of the previous page.
  list(
    projectId: string,
    { limit, before, key }: { limit: number; before?: string; key?: string },
  ): Promise<AuditEvent[]> {
    const query = db("audit_events")
      .where({ project_id: projectId })
      .orderBy("id", "desc")
      .limit(limit);
    if (before) void query.where("id", "<", before);
    if (key) void query.whereRaw("? = ANY(keys)", [key]);
    return query;
  },
});

export type AuditDAL = ReturnType<typeof auditDALFactory>;
