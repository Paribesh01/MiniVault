import { existsSync } from "node:fs";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  // Only this computer can connect, unless this is changed. The Docker image sets 0.0.0.0.
  HOST: z.string().min(1).default("127.0.0.1"),
  MASTER_KEY: z
    .string()
    .regex(/^[0-9a-f]{64}$/i, "must be 32 bytes written as 64 hex characters")
    .transform((hex) => Buffer.from(hex, "hex")),
  ADMIN_TOKEN: z.string().min(32),
});

export type Config = z.infer<typeof schema>;

export const loadConfig = (): Config => {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Bad configuration (run "npm run setup" first):\n${problems.join("\n")}`);
  }
  return result.data;
};
