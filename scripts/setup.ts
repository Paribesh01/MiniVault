// Creates .env with fresh random keys. Never overwrites an existing one,
// because losing the master key means losing every secret.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) {
  console.log(".env already exists, leaving it alone");
} else {
  const env = readFileSync(".env.example", "utf8")
    .replace(/^MASTER_KEY=$/m, `MASTER_KEY=${randomBytes(32).toString("hex")}`)
    .replace(/^ADMIN_TOKEN=$/m, `ADMIN_TOKEN=${randomBytes(32).toString("hex")}`);
  writeFileSync(".env", env, { mode: 0o600 });
  console.log("Created .env with a new master key and admin token");
}
