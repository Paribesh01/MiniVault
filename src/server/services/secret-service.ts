import type { FolderDAL } from "../dal/folder-dal.js";
import type { ImportDAL } from "../dal/import-dal.js";
import type { SecretDAL, SecretVersionDAL, SecretWithValue } from "../dal/secret-dal.js";
import type { Db } from "../db/connection.js";
import { decrypt, encrypt } from "../lib/crypto.js";
import { conflict, isUniqueViolation, notFound } from "../lib/errors.js";
import type { FolderLocation, FolderService } from "./folder-service.js";
import type { ProjectService } from "./project-service.js";
import type { AuditService } from "./audit-service.js";
import type { Actor } from "./auth-service.js";

type Deps = {
  db: Db;
  secretDAL: SecretDAL;
  secretVersionDAL: SecretVersionDAL;
  importDAL: ImportDAL;
  folderDAL: FolderDAL;
  folderService: FolderService;
  projectService: ProjectService;
  auditService: AuditService;
};

type EncryptedRow = { ciphertext: Buffer; iv: Buffer; auth_tag: Buffer };

export const secretServiceFactory = (deps: Deps) => {
  const { db, secretDAL, secretVersionDAL, importDAL, folderDAL } = deps;
  const { folderService, projectService, auditService } = deps;

  const decryptRow = (row: EncryptedRow, projectKey: Buffer) =>
    decrypt({ ciphertext: row.ciphertext, iv: row.iv, authTag: row.auth_tag }, projectKey).toString(
      "utf8",
    );

  return {
    async create(actor: Actor, input: FolderLocation & { key: string; value: string }) {
      const folder = await folderService.resolve(actor, input);
      const value = encrypt(
        Buffer.from(input.value),
        await projectService.getProjectKey(actor.projectId),
      );
      try {
        return await db.transaction(async (tx) => {
          const secret = await secretDAL.create({ folderId: folder.id, key: input.key }, tx);
          await secretVersionDAL.create({ secretId: secret.id, version: 1, value }, tx);
          await auditService.record(
            actor,
            "secret.create",
            { folderId: folder.id, keys: [input.key] },
            tx,
          );
          return secret;
        });
      } catch (error) {
        if (isUniqueViolation(error, "secrets_folder_key_unique")) {
          throw conflict(`"${input.key}" already exists in this folder`);
        }
        throw error;
      }
    },

    async get(actor: Actor, id: string) {
      const secret = await secretDAL.find(id, actor);
      if (!secret) throw notFound("Secret");
      const value = decryptRow(secret, await projectService.getProjectKey(actor.projectId));
      await auditService.record(actor, "secret.read", {
        folderId: secret.folder_id,
        keys: [secret.key],
      });
      return { secret, value };
    },

    // Lists the folder's own secrets plus the ones it imports.
    // Values are only decrypted when asked for.
    async list(actor: Actor, location: FolderLocation, withValues: boolean) {
      const folder = await folderService.resolve(actor, location);
      const imports = await importDAL.listByDestination(folder.id);

      const locations = await folderDAL.findLocations([
        folder.id,
        ...imports.map((i) => i.source_folder_id),
      ]);

      // A token for one environment never sees another one's secrets, not even
      // through an import. The answer says what was left out.
      const isHidden = (folderId: string) =>
        actor.environmentId !== null &&
        locations.get(folderId)?.env !== actor.token.environment_slug;

      // Lowest priority first: imports from top to bottom, then the folder itself.
      // Only these folders are read, never their imports, so imports go one level deep.
      const folderIds = [...imports.map((i) => i.source_folder_id), folder.id].filter(
        (id) => !isHidden(id),
      );
      const rows = await secretDAL.listByFolders(folderIds);

      const winners = new Map<string, SecretWithValue>();
      for (const folderId of folderIds) {
        for (const row of rows.filter((r) => r.folder_id === folderId)) winners.set(row.key, row);
      }

      const projectKey = withValues ? await projectService.getProjectKey(actor.projectId) : undefined;
      const secrets = [...winners.values()]
        .sort((a, b) => (a.key < b.key ? -1 : 1))
        .map((secret) => ({
          secret,
          value: projectKey && decryptRow(secret, projectKey),
          importedFrom:
            secret.folder_id === folder.id ? undefined : locations.get(secret.folder_id),
        }));

      if (withValues) {
        // One event per folder, so an imported secret is recorded where it really lives.
        for (const folderId of folderIds) {
          const keys = secrets.filter((s) => s.secret.folder_id === folderId);
          if (keys.length === 0) continue;
          await auditService.record(actor, "secret.read", {
            folderId,
            keys: keys.map((s) => s.secret.key),
          });
        }
      }

      return {
        secrets,
        imports: imports.map((i) => ({
          id: i.id,
          position: i.position,
          source: locations.get(i.source_folder_id),
          hidden: isHidden(i.source_folder_id),
        })),
      };
    },

    async update(actor: Actor, id: string, newValue: string) {
      const value = encrypt(Buffer.from(newValue), await projectService.getProjectKey(actor.projectId));
      return db.transaction(async (tx) => {
        const secret = await secretDAL.bumpVersion(id, actor, tx);
        if (!secret) throw notFound("Secret");
        await secretVersionDAL.create({ secretId: id, version: secret.current_version, value }, tx);
        await auditService.record(
          actor,
          "secret.update",
          {
            folderId: secret.folder_id,
            keys: [secret.key],
            detail: `version ${secret.current_version}`,
          },
          tx,
        );
        return secret;
      });
    },

    async listVersions(actor: Actor, id: string, withValues: boolean) {
      const secret = await secretDAL.find(id, actor);
      if (!secret) throw notFound("Secret");
      const versions = await secretVersionDAL.list(id);
      const projectKey = withValues ? await projectService.getProjectKey(actor.projectId) : undefined;
      const found = versions.map((version) => ({
        version,
        value: projectKey && decryptRow(version, projectKey),
      }));
      if (withValues) {
        await auditService.record(actor, "secret.read_versions", {
          folderId: secret.folder_id,
          keys: [secret.key],
        });
      }
      return found;
    },

    // Rolling back never removes anything: it saves the old value as a new version.
    async rollback(actor: Actor, id: string, toVersion: number) {
      const projectKey = await projectService.getProjectKey(actor.projectId);
      return db.transaction(async (tx) => {
        const secret = await secretDAL.bumpVersion(id, actor, tx);
        if (!secret) throw notFound("Secret");
        const old = await secretVersionDAL.find(id, toVersion, tx);
        if (!old) throw notFound(`Version ${toVersion}`);
        // Encrypt again rather than copy the row, so the IV is never reused.
        const value = encrypt(Buffer.from(decryptRow(old, projectKey)), projectKey);
        await secretVersionDAL.create({ secretId: id, version: secret.current_version, value }, tx);
        await auditService.record(
          actor,
          "secret.rollback",
          { folderId: secret.folder_id, keys: [secret.key], detail: `to version ${toVersion}` },
          tx,
        );
        return secret;
      });
    },

    async delete(actor: Actor, id: string) {
      await db.transaction(async (tx) => {
        const secret = await secretDAL.delete(id, actor, tx);
        if (!secret) throw notFound("Secret");
        await auditService.record(
          actor,
          "secret.delete",
          { folderId: secret.folder_id, keys: [secret.key] },
          tx,
        );
      });
    },
  };
};

export type SecretService = ReturnType<typeof secretServiceFactory>;
