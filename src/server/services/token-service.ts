import { randomBytes } from "node:crypto";
import type { EnvironmentDAL } from "../dal/environment-dal.js";
import type { ProjectDAL } from "../dal/project-dal.js";
import type { Access, TokenDAL } from "../dal/token-dal.js";
import type { Db, Tx } from "../db/connection.js";
import { hashToken } from "../lib/crypto.js";
import { badRequest, conflict, isUniqueViolation, notFound } from "../lib/errors.js";
import type { AuditService } from "./audit-service.js";
import type { Actor } from "./auth-service.js";

type Deps = {
  auditService: AuditService;
  db: Db;
  tokenDAL: TokenDAL;
  projectDAL: ProjectDAL;
  environmentDAL: EnvironmentDAL;
};

export const tokenServiceFactory = (deps: Deps) => {
  const { db, tokenDAL, projectDAL, environmentDAL, auditService } = deps;

  // Only the hash is stored, so this return value is the one chance to see the token.
  const issue = async (
    data: { projectId: string; name: string; access: Access; environmentId: string | null },
    tx: Tx,
  ): Promise<string> => {
    const token = `mv_${randomBytes(32).toString("base64url")}`;
    await tokenDAL.create({ ...data, tokenHash: hashToken(token) }, tx);
    return token;
  };

  return {
    // Every new project starts with one token that can do everything.
    issueOwner: (projectId: string, tx: Tx) =>
      issue({ projectId, name: "Owner", access: "owner", environmentId: null }, tx),

    async create(actor: Actor, input: { name: string; access: Access; env?: string }) {
      const { projectId } = actor;
      if (input.access === "owner" && input.env) {
        throw badRequest("An owner token can't be limited to one environment");
      }
      const environment = input.env && (await environmentDAL.findBySlug(projectId, input.env));
      if (input.env && !environment) throw notFound(`Environment "${input.env}"`);

      try {
        return await db.transaction(async (tx) => {
          const { name, access } = input;
          const environmentId = environment ? environment.id : null;
          const token = await issue({ projectId, name, access, environmentId }, tx);
          const detail = `"${name}", ${access} access to ${input.env ?? "every environment"}`;
          await auditService.record(actor, "token.create", { detail }, tx);
          return token;
        });
      } catch (error) {
        if (isUniqueViolation(error, "api_tokens_project_name_unique")) {
          throw conflict(`A token named "${input.name}" already exists`);
        }
        throw error;
      }
    },

    list: (projectId: string) => tokenDAL.listByProject(projectId),

    // Works from the next request on, because every request looks its token up.
    async cancel(actor: Actor, id: string) {
      const { projectId } = actor;
      await db.transaction(async (tx) => {
        // One at a time: otherwise two owners could cancel each other at the same moment.
        await projectDAL.lock(projectId, tx);
        const tokens = await tokenDAL.listByProject(projectId, tx);
        const token = tokens.find((t) => t.id === id);
        if (!token) throw notFound("Token");
        if (token.access === "owner" && tokens.filter((t) => t.access === "owner").length === 1) {
          throw conflict("This is the last owner token. Create another owner token first.");
        }
        await tokenDAL.delete(id, tx);
        await auditService.record(actor, "token.cancel", { detail: `"${token.name}"` }, tx);
      });
    },
  };
};

export type TokenService = ReturnType<typeof tokenServiceFactory>;
