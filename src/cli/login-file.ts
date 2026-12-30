import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type Login = { server: string; token: string };

const file = join(homedir(), ".minivault", "config.json");

// Holds the project token only. Secrets are never written to disk.
export const saveLogin = (login: Login) => {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify(login, null, 2), { mode: 0o600 });
  chmodSync(file, 0o600); // in case the file already existed with wider access
  return file;
};

export const readLogin = (): Login => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new Error('Not logged in. Run "minivault login" first.');
  }
};
