import { loadConfig } from "../src/server/config.js";
import { createDb } from "../src/server/db/connection.js";

const db = createDb(loadConfig().DATABASE_URL);
try {
  const [, applied] = await db.migrate.latest();
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Already up to date");
} finally {
  await db.destroy();
}
