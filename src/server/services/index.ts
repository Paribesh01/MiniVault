import { environmentDALFactory } from "../dal/environment-dal.js";
import { folderDALFactory } from "../dal/folder-dal.js";
import { importDALFactory } from "../dal/import-dal.js";
import { projectDALFactory } from "../dal/project-dal.js";
import { secretDALFactory, secretVersionDALFactory } from "../dal/secret-dal.js";
import { tokenDALFactory } from "../dal/token-dal.js";
import type { Db } from "../db/connection.js";
import { authServiceFactory } from "./auth-service.js";
import { folderServiceFactory } from "./folder-service.js";
import { importServiceFactory } from "./import-service.js";
import { projectServiceFactory } from "./project-service.js";
import { secretServiceFactory } from "./secret-service.js";
import { tokenServiceFactory } from "./token-service.js";

export type ServiceConfig = { masterKey: Buffer; adminToken: string };

// Everything is wired together here, so each service states what it needs.
export const createServices = (db: Db, { masterKey, adminToken }: ServiceConfig) => {
  const projectDAL = projectDALFactory(db);
  const environmentDAL = environmentDALFactory(db);
  const folderDAL = folderDALFactory(db);
  const secretDAL = secretDALFactory(db);
  const secretVersionDAL = secretVersionDALFactory(db);
  const importDAL = importDALFactory(db);
  const tokenDAL = tokenDALFactory(db);

  const auth = authServiceFactory({ tokenDAL, adminToken });
  const tokens = tokenServiceFactory({ db, tokenDAL, projectDAL, environmentDAL });
  const projects = projectServiceFactory({
    db,
    masterKey,
    projectDAL,
    environmentDAL,
    folderDAL,
    tokenService: tokens,
  });

  const folders = folderServiceFactory({ environmentDAL, folderDAL });
  const secrets = secretServiceFactory({
    db,
    secretDAL,
    secretVersionDAL,
    importDAL,
    folderDAL,
    folderService: folders,
    projectService: projects,
  });
  const imports = importServiceFactory({ db, importDAL, folderDAL, folderService: folders });

  return { auth, tokens, projects, folders, secrets, imports };
};

export type Services = ReturnType<typeof createServices>;
