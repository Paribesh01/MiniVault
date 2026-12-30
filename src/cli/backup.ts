import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, renameSync, rmSync } from "node:fs";
import { createInterface } from "node:readline/promises";

// These run Postgres's own tools inside the database container, so nothing has to be
// installed. They need the folder that holds MiniVault's docker-compose.yml.
const inDatabase = (script: string, files: { input?: string; output?: string }) =>
  new Promise<void>((resolve, reject) => {
    const input = files.input ? openSync(files.input, "r") : "ignore";
    // Only you can read the file. "wx" never overwrites an existing one.
    const output = files.output ? openSync(files.output, "wx", 0o600) : "ignore";
    const child = spawn("docker", ["compose", "exec", "-T", "db", "sh", "-c", script], {
      stdio: [input, output, "inherit"],
    });
    const done = (error?: Error) => {
      for (const file of [input, output]) if (typeof file === "number") closeSync(file);
      if (error) reject(error);
      else resolve();
    };
    child.once("error", () => done(new Error("Could not run docker. Is it installed?")));
    child.once("close", (code) =>
      done(
        code === 0
          ? undefined
          : new Error("The database step failed, see above. Is this MiniVault's folder?"),
      ),
    );
  });

const newFileName = (prefix: string) =>
  `${prefix}-${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}.dump`;

export const backup = async (file = newFileName("minivault")) => {
  if (existsSync(file)) throw new Error(`${file} already exists`);
  // Gets its real name only when complete, so half a backup never looks like a good one.
  const partial = `${file}.partial`;
  try {
    await inDatabase('pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"', { output: partial });
    renameSync(partial, file);
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }
  return file;
};

// Turns the backup into SQL first, which fails if the file is damaged.
const READ_BACKUP = `set -e
sql=$(mktemp)
trap 'rm -f "$sql"' EXIT
echo "SET client_min_messages = warning; SET lock_timeout = '10s'; DROP SCHEMA public CASCADE; CREATE SCHEMA public;" > "$sql"
echo "ALTER SCHEMA public OWNER TO pg_database_owner;" >> "$sql"
pg_restore -f - >> "$sql"
grep -q "CREATE TABLE public.secret_versions" "$sql" || { echo "This is not a MiniVault backup" >&2; exit 1; }
`;
// One transaction (-1): either the whole backup is restored or nothing changes.
const RESTORE = `${READ_BACKUP}
psql -q -1 -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "$sql" > /dev/null`;

export const restore = async (file: string, isConfirmed: boolean) => {
  if (!existsSync(file)) throw new Error(`${file} doesn't exist`);
  await inDatabase(READ_BACKUP, { input: file });

  if (!isConfirmed) {
    const input = createInterface({ input: process.stdin, output: process.stderr });
    const answer = await Promise.race([
      input.question(`This replaces everything in MiniVault with ${file}. Type "restore": `),
      new Promise<string>((resolve) => input.once("close", () => resolve(""))),
    ]);
    input.close();
    if (answer.trim() !== "restore") throw new Error("Stopped. Nothing was changed.");
  }

  const safetyCopy = await backup(newFileName("before-restore"));
  console.log(`Saved what you had to ${safetyCopy}`);
  await inDatabase(RESTORE, { input: file });
};
