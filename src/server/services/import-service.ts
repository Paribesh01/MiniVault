import type { FolderDAL } from "../dal/folder-dal.js";
import type { ImportDAL } from "../dal/import-dal.js";
import type { Db } from "../db/connection.js";
import { badRequest, conflict, isUniqueViolation, notFound } from "../lib/errors.js";
import type { FolderLocation, FolderService } from "./folder-service.js";
import type { AuditService } from "./audit-service.js";
import type { Actor } from "./auth-service.js";

type Deps = {
  db: Db;
  importDAL: ImportDAL;
  folderDAL: FolderDAL;
  folderService: FolderService;
  auditService: AuditService;
};

export const importServiceFactory = ({
  db,
  importDAL,
  folderDAL,
  folderService,
  auditService,
}: Deps) => ({
  // Both folders are looked up inside the token's project, so an import can't cross projects.
  async create(actor: Actor, input: { destination: FolderLocation; source: FolderLocation }) {
    const destination = await folderService.resolve(actor, input.destination);
    const source = await folderService.resolve(actor, input.source);
    if (destination.id === source.id) throw badRequest("A folder can't import itself");

    try {
      return await db.transaction(async (tx) => {
        // Without this lock, two requests can read the same last position and
        // both try to insert the next one.
        if (!(await folderDAL.lock(destination.id, tx))) throw notFound("Folder");
        const last = await importDAL.findLastPosition(destination.id, tx);
        const created = await importDAL.create(
          { destinationFolderId: destination.id, sourceFolderId: source.id, position: last + 1 },
          tx,
        );
        const detail = `from ${input.source.env}:${input.source.path}`;
        await auditService.record(
          actor,
          "import.create",
          { folderId: destination.id, detail },
          tx,
        );
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error, "secret_imports_source_unique")) {
        throw conflict("This folder already has that import");
      }
      throw error;
    }
  },

  async delete(actor: Actor, id: string) {
    await db.transaction(async (tx) => {
      const deleted = await importDAL.delete(id, actor, tx);
      if (!deleted) throw notFound("Import");
      const { destination_folder_id: folderId, source_folder_id: sourceId } = deleted;
      const source = (await folderDAL.findLocations([sourceId], tx)).get(sourceId);
      const detail = source && `from ${source.env}:${source.path}`;
      await auditService.record(actor, "import.delete", { folderId, detail }, tx);
    });
  },
});

export type ImportService = ReturnType<typeof importServiceFactory>;
