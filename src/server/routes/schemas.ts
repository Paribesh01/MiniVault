import { z } from "zod";

const slug = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be lowercase letters, numbers and dashes");
const folderName = z
  .string()
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "must be letters, numbers, dashes and underscores");
const path = z
  .string()
  .max(1024)
  .regex(/^\/([A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\/?)?$/, 'must look like "/" or "/api/payments"');

const displayName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^\P{Cc}*$/u, "must not contain control characters");

export const createProjectBody = z.object({
  name: displayName,
  slug: slug.optional(),
});

export const idParams = z.object({ id: z.uuid() });

export const createFolderBody = z.object({
  env: slug,
  path: path.default("/"),
  name: folderName,
});

// Keys become environment variables, so they follow the same naming rule.
const secretKey = z
  .string()
  .max(255)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be letters, numbers and underscores");
const secretValue = z
  .string()
  .max(65_536)
  .refine((value) => !value.includes("\0"), "must not contain a null character");
const withValues = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

export const listSecretsQuery = z.object({ env: slug, path: path.default("/"), values: withValues });

export const createSecretBody = z.object({
  env: slug,
  path: path.default("/"),
  key: secretKey,
  value: secretValue,
});

export const updateSecretBody = z.object({ value: secretValue });

export const listVersionsQuery = z.object({ values: withValues });

export const rollbackBody = z.object({ version: z.int32().min(1) });

export const createImportBody = z.object({
  env: slug,
  path: path.default("/"),
  sourceEnv: slug,
  sourcePath: path.default("/"),
});

// Access has no default: whoever makes a token should decide what it can do.
export const createTokenBody = z.object({
  name: displayName,
  access: z.enum(["read", "write", "owner"]),
  env: slug.optional(),
});

export const listAuditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z
    .string()
    .regex(/^\d{1,18}$/, "must be an event id")
    .optional(),
  key: secretKey.optional(),
});
