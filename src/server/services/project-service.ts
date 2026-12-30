import type { EnvironmentDAL } from "../dal/environment-dal.js";
import type { FolderDAL } from "../dal/folder-dal.js";
import type { ProjectDAL } from "../dal/project-dal.js";
import type { Db } from "../db/connection.js";
import { decrypt, encrypt, generateKey } from "../lib/crypto.js";
import { badRequest, conflict, isUniqueViolation, notFound } from "../lib/errors.js";
import type { AuditService } from "./audit-service.js";
import type { Actor } from "./auth-service.js";
import type { TokenService } from "./token-service.js";

const DEFAULT_ENVIRONMENTS = [
  { name: "Development", slug: "dev" },
  { name: "Staging", slug: "staging" },
  { name: "Production", slug: "prod" },
];

type Deps = {
  db: Db;
  masterKey: Buffer;
  projectDAL: ProjectDAL;
  environmentDAL: EnvironmentDAL;
  folderDAL: FolderDAL;
  tokenService: TokenService;
  auditService: AuditService;
};

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const projectServiceFactory = (deps: Deps) => {
  const { db, masterKey, projectDAL, environmentDAL, folderDAL, tokenService, auditService } =
    deps;

  const getProject = async (projectId: string) => {
    const project = await projectDAL.findById(projectId);
    if (!project) throw notFound("Project");
    return project;
  };

  return {
    async create(input: { name: string; slug?: string }) {
      const slug = input.slug ?? slugify(input.name);
      if (!slug) throw badRequest("Could not make a slug from this name, so please send one");

      try {
        return await db.transaction(async (tx) => {
          const key = encrypt(generateKey(), masterKey);
          const project = await projectDAL.create({ name: input.name, slug, key }, tx);
          const environments = await environmentDAL.createMany(
            DEFAULT_ENVIRONMENTS.map((env, i) => ({
              ...env,
              project_id: project.id,
              position: i + 1,
            })),
            tx,
          );
          await folderDAL.createRoots(
            environments.map((env) => env.id),
            tx,
          );
          const token = await tokenService.issueOwner(project.id, tx);
          const admin = { projectId: project.id, token: { name: "Admin token" } };
          await auditService.record(admin, "project.create", { detail: `"${project.name}"` }, tx);
          return { project, environments, token };
        });
      } catch (error) {
        if (isUniqueViolation(error, "projects_slug_unique")) {
          throw conflict(`A project with the slug "${slug}" already exists`);
        }
        throw error;
      }
    },

    getProject,

    async listEnvironments({ projectId, environmentId }: Actor) {
      const environments = await environmentDAL.listByProject(projectId);
      return environments.filter((env) => !environmentId || env.id === environmentId);
    },

    // The plain project key only ever lives in memory.
    async getProjectKey(projectId: string): Promise<Buffer> {
      const project = await getProject(projectId);
      return decrypt(
        {
          ciphertext: project.key_ciphertext,
          iv: project.key_iv,
          authTag: project.key_auth_tag,
        },
        masterKey,
      );
    },
  };
};

export type ProjectService = ReturnType<typeof projectServiceFactory>;
