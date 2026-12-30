import type { AuditDAL } from "../dal/audit-dal.js";
import type { FolderDAL } from "../dal/folder-dal.js";
import type { Tx } from "../db/connection.js";
import type { Actor } from "./auth-service.js";

export type Action =
  | "project.create"
  | "folder.create"
  | "secret.read"
  | "secret.read_versions"
  | "secret.create"
  | "secret.update"
  | "secret.rollback"
  | "secret.delete"
  | "import.create"
  | "import.delete"
  | "token.create"
  | "token.cancel";

type What = { folderId?: string; keys?: string[]; detail?: string };
type Deps = { auditDAL: AuditDAL; folderDAL: FolderDAL };

export const auditServiceFactory = ({ auditDAL, folderDAL }: Deps) => ({
  // Never pass a secret's value in here.
  // Changes pass their transaction, so a change and its record are saved together or
  // not at all. Reads record first and hand out the value after.
  async record(
    who: { projectId: string; token: { name: string } },
    action: Action,
    { folderId, keys = [], detail }: What,
    tx?: Tx,
  ) {
    const place = folderId && (await folderDAL.findLocations([folderId], tx)).get(folderId);
    await auditDAL.create(
      {
        project_id: who.projectId,
        token_name: who.token.name,
        action,
        env: place ? place.env : null,
        path: place ? place.path : null,
        keys,
        detail: detail ?? null,
      },
      tx,
    );
  },

  list: (actor: Actor, page: { limit: number; before?: string; key?: string }) =>
    auditDAL.list(actor.projectId, page),
});

export type AuditService = ReturnType<typeof auditServiceFactory>;
