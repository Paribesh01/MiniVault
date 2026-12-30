import type { FolderDAL } from "../dal/folder-dal.js";
import type { ImportDAL } from "../dal/import-dal.js";
import type { Db } from "../db/connection.js";
import { badRequest, conflict, isUniqueViolation, notFound } from "../lib/errors.js";
import type { FolderLocation, FolderService } from "./folder-service.js";

type Deps = { db: Db; importDAL: ImportDAL; folderDAL: FolderDAL; folderService: FolderService };

export const importServiceFactory = ({ db, importDAL, folderDAL, folderService }: Deps) => ({
  // Both folders are looked up inside the token's project, so an import can't cross projects.
  async create(projectId: string, input: { destination: FolderLocation; source: FolderLocation }) {
    const destination = await folderService.resolve(projectId, input.destination);
    const source = await folderService.resolve(projectId, input.source);
    if (destination.id === source.id) throw badRequest("A folder can't import itself");

    try {
      return await db.transaction(async (tx) => {
        // Without this lock, two requests can read the same last position and
        // both try to insert the next one. The README explains the race.
        if (!(await folderDAL.lock(destination.id, tx))) throw notFound("Folder");
        const last = await importDAL.findLastPosition(destination.id, tx);
        return importDAL.create(
          { destinationFolderId: destination.id, sourceFolderId: source.id, position: last + 1 },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error, "secret_imports_source_unique")) {
        throw conflict("This folder already has that import");
      }
      throw error;
    }
  },

  async delete(projectId: string, id: string) {
    if (!(await importDAL.delete(id, projectId))) throw notFound("Import");
  },
});

export type ImportService = ReturnType<typeof importServiceFactory>;
