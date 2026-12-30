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

export const createProjectBody = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^\P{Cc}*$/u, "must not contain control characters"),
  slug: slug.optional(),
});

export const idParams = z.object({ id: z.uuid() });

export const createFolderBody = z.object({
  env: slug,
  path: path.default("/"),
  name: folderName,
});
