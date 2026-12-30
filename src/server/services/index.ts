import { environmentDALFactory } from "../dal/environment-dal.js";
import { folderDALFactory } from "../dal/folder-dal.js";
import { projectDALFactory } from "../dal/project-dal.js";
import { tokenDALFactory } from "../dal/token-dal.js";
import type { Db } from "../db/connection.js";
import { authServiceFactory } from "./auth-service.js";
import { projectServiceFactory } from "./project-service.js";

export type ServiceConfig = { masterKey: Buffer; adminToken: string };

// Everything is wired together here, so each service states what it needs.
export const createServices = (db: Db, { masterKey, adminToken }: ServiceConfig) => {
  const projectDAL = projectDALFactory(db);
  const environmentDAL = environmentDALFactory(db);
  const folderDAL = folderDALFactory(db);
  const tokenDAL = tokenDALFactory(db);

  const auth = authServiceFactory({ tokenDAL, adminToken });
  const projects = projectServiceFactory({
    db,
    masterKey,
    projectDAL,
    environmentDAL,
    folderDAL,
    authService: auth,
  });

  return { auth, projects };
};

export type Services = ReturnType<typeof createServices>;
