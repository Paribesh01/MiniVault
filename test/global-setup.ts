import { createDb } from "../src/server/db/connection.js";
import { TEST_DATABASE_URL } from "./test-db.js";

export default async () => {
  const url = new URL(TEST_DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!name.endsWith("_test")) throw new Error("The test database name must end in _test");

  url.pathname = "/postgres";
  const admin = createDb(url.toString(), 1);
  const { rows } = await admin.raw("SELECT 1 FROM pg_database WHERE datname = ?", [name]);
  if (rows.length === 0) await admin.raw("CREATE DATABASE ??", [name]);
  await admin.destroy();

  const db = createDb(TEST_DATABASE_URL, 1);
  await db.migrate.latest();
  await db.raw("TRUNCATE projects CASCADE");
  await db.destroy();
};
