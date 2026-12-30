import type { EnvironmentDAL } from "../dal/environment-dal.js";
import type { Folder, FolderDAL } from "../dal/folder-dal.js";
import { conflict, forbidden, isUniqueViolation, notFound } from "../lib/errors.js";
import type { Actor } from "./auth-service.js";

export type FolderLocation = { env: string; path: string };

type Deps = { environmentDAL: EnvironmentDAL; folderDAL: FolderDAL };

export const folderServiceFactory = ({ environmentDAL, folderDAL }: Deps) => {
  // Walks from the root folder down, one name at a time.
  const resolve = async (actor: Actor, { env, path }: FolderLocation): Promise<Folder> => {
    if (actor.environmentId && env !== actor.token.environment_slug) {
      throw forbidden(`This token only works in ${actor.token.environment_slug}`);
    }
    const environment = await environmentDAL.findBySlug(actor.projectId, env);
    if (!environment) throw notFound(`Environment "${env}"`);

    let folder = await folderDAL.findRoot(environment.id);
    for (const name of path.split("/").filter(Boolean)) {
      folder = folder && (await folderDAL.findChild(folder.id, name));
    }
    if (!folder) throw notFound(`Folder "${path}" in ${env}`);
    return folder;
  };

  return {
    resolve,

    async create(actor: Actor, input: FolderLocation & { name: string }): Promise<Folder> {
      const parent = await resolve(actor, input);
      try {
        return await folderDAL.create({
          environmentId: parent.environment_id,
          parentId: parent.id,
          name: input.name,
        });
      } catch (error) {
        if (isUniqueViolation(error, "folders_parent_name_unique")) {
          throw conflict(`A folder named "${input.name}" already exists here`);
        }
        throw error;
      }
    },
  };
};

export type FolderService = ReturnType<typeof folderServiceFactory>;
