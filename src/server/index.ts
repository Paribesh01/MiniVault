import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/connection.js";

const config = loadConfig();
const db = createDb(config.DATABASE_URL);
await db.migrate.latest();

const app = buildApp({
  db,
  masterKey: config.MASTER_KEY,
  adminToken: config.ADMIN_TOKEN,
  logger: true,
});
app.addHook("onClose", () => db.destroy());

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void app.close());
}
await app.listen({ port: config.PORT, host: "127.0.0.1" });
