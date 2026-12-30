import type { SecretDAL, SecretVersionDAL } from "../dal/secret-dal.js";
import type { Db } from "../db/connection.js";
import { decrypt, encrypt } from "../lib/crypto.js";
import { conflict, isUniqueViolation, notFound } from "../lib/errors.js";
import type { FolderLocation, FolderService } from "./folder-service.js";
import type { ProjectService } from "./project-service.js";

type Deps = {
  db: Db;
  secretDAL: SecretDAL;
  secretVersionDAL: SecretVersionDAL;
  folderService: FolderService;
  projectService: ProjectService;
};

type EncryptedRow = { ciphertext: Buffer; iv: Buffer; auth_tag: Buffer };

export const secretServiceFactory = (deps: Deps) => {
  const { db, secretDAL, secretVersionDAL, folderService, projectService } = deps;

  const decryptRow = (row: EncryptedRow, projectKey: Buffer) =>
    decrypt({ ciphertext: row.ciphertext, iv: row.iv, authTag: row.auth_tag }, projectKey).toString(
      "utf8",
    );

  return {
    async create(projectId: string, input: FolderLocation & { key: string; value: string }) {
      const folder = await folderService.resolve(projectId, input);
      const value = encrypt(
        Buffer.from(input.value),
        await projectService.getProjectKey(projectId),
      );
      try {
        return await db.transaction(async (tx) => {
          const secret = await secretDAL.create({ folderId: folder.id, key: input.key }, tx);
          await secretVersionDAL.create({ secretId: secret.id, version: 1, value }, tx);
          return secret;
        });
      } catch (error) {
        if (isUniqueViolation(error, "secrets_folder_key_unique")) {
          throw conflict(`"${input.key}" already exists in this folder`);
        }
        throw error;
      }
    },

    async get(projectId: string, id: string) {
      const secret = await secretDAL.find(id, projectId);
      if (!secret) throw notFound("Secret");
      return {
        secret,
        value: decryptRow(secret, await projectService.getProjectKey(projectId)),
      };
    },

    // Values are only decrypted when asked for.
    async list(projectId: string, location: FolderLocation, withValues: boolean) {
      const folder = await folderService.resolve(projectId, location);
      const secrets = await secretDAL.listByFolders([folder.id]);
      const projectKey = withValues ? await projectService.getProjectKey(projectId) : undefined;
      return secrets.map((secret) => ({
        secret,
        value: projectKey && decryptRow(secret, projectKey),
      }));
    },

    async update(projectId: string, id: string, newValue: string) {
      const value = encrypt(Buffer.from(newValue), await projectService.getProjectKey(projectId));
      return db.transaction(async (tx) => {
        const secret = await secretDAL.bumpVersion(id, projectId, tx);
        if (!secret) throw notFound("Secret");
        await secretVersionDAL.create({ secretId: id, version: secret.current_version, value }, tx);
        return secret;
      });
    },

    async listVersions(projectId: string, id: string, withValues: boolean) {
      if (!(await secretDAL.find(id, projectId))) throw notFound("Secret");
      const versions = await secretVersionDAL.list(id);
      const projectKey = withValues ? await projectService.getProjectKey(projectId) : undefined;
      return versions.map((version) => ({
        version,
        value: projectKey && decryptRow(version, projectKey),
      }));
    },

    // Rolling back never removes anything: it saves the old value as a new version.
    async rollback(projectId: string, id: string, toVersion: number) {
      const projectKey = await projectService.getProjectKey(projectId);
      return db.transaction(async (tx) => {
        const secret = await secretDAL.bumpVersion(id, projectId, tx);
        if (!secret) throw notFound("Secret");
        const old = await secretVersionDAL.find(id, toVersion, tx);
        if (!old) throw notFound(`Version ${toVersion}`);
        // Encrypt again rather than copy the row, so the IV is never reused.
        const value = encrypt(Buffer.from(decryptRow(old, projectKey)), projectKey);
        await secretVersionDAL.create({ secretId: id, version: secret.current_version, value }, tx);
        return secret;
      });
    },

    async delete(projectId: string, id: string) {
      if (!(await secretDAL.delete(id, projectId))) throw notFound("Secret");
    },
  };
};

export type SecretService = ReturnType<typeof secretServiceFactory>;
