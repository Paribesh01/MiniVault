// Compares ways of adding 20 imports to one folder at the same moment.
// Runs on your dev database in a temporary project, which it removes at the end.
import { randomBytes, randomUUID } from "node:crypto";
import { loadConfig } from "../src/server/config.js";
import { importDALFactory } from "../src/server/dal/import-dal.js";
import { createDb, type Tx } from "../src/server/db/connection.js";
import { createServices } from "../src/server/services/index.js";

const ROUNDS = 50;
const IMPORTS = 20;
// Fewer rounds here: Postgres waits a full second before it reports each deadlock.
const CROSSED_ROUNDS = 10;

const config = loadConfig();
const db = createDb(config.DATABASE_URL, IMPORTS);
const importDAL = importDALFactory(db);
const { projects } = createServices(db, {
  masterKey: config.MASTER_KEY,
  adminToken: randomBytes(32).toString("hex"),
});

// What each strategy does before it reads the last position.
const strategies: Record<string, (folderId: string, tx: Tx) => Promise<unknown>> = {
  "no lock (the bug)": async () => {},
  "advisory lock": (id, tx) =>
    tx.raw("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [id]),
  "row lock, FOR UPDATE": (id, tx) => tx("folders").where({ id }).forUpdate().first("id"),
  "row lock, FOR NO KEY UPDATE": (id, tx) =>
    tx("folders").where({ id }).forNoKeyUpdate().first("id"),
};

const { project, environments } = await projects.create({ name: "Race", slug: `race-${randomUUID()}` });
const environmentId = environments[0]!.id;
const root = await db("folders").where({ environment_id: environmentId }).first("id");

const newFolders = async (count: number): Promise<string[]> => {
  const rows = Array.from({ length: count }, () => ({
    environment_id: environmentId,
    parent_id: root.id,
    name: randomUUID(),
  }));
  return (await db("folders").insert(rows).returning("id")).map((row) => row.id);
};

const errors = new Map<string, number>();
// Runs all imports at once and returns how many failed.
const runAtOnce = async (lock: (typeof strategies)[string], pairs: [string, string][]) => {
  const results = await Promise.allSettled(
    pairs.map(([to, from]) =>
      db.transaction(async (tx) => {
        await lock(to, tx);
        const position = (await importDAL.findLastPosition(to, tx)) + 1;
        await importDAL.create({ destinationFolderId: to, sourceFolderId: from, position }, tx);
      }),
    ),
  );
  const failed = results.filter((r) => r.status === "rejected");
  for (const { reason } of failed) {
    const text = reason.constraint ? `duplicate key: ${reason.constraint}` : reason.message.split(" - ").pop();
    errors.set(text, (errors.get(text) ?? 0) + 1);
  }
  return failed.length;
};

try {
  console.log(`${ROUNDS} rounds of ${IMPORTS} imports at once\n`);
  const table: Record<string, object> = {};
  for (const [name, lock] of Object.entries(strategies)) {
    let failed = 0;
    let gaps = 0;
    let crossedFailed = 0;
    let ms = 0;
    for (let round = 0; round < ROUNDS; round++) {
      const [to, ...sources] = await newFolders(IMPORTS + 1);
      const start = performance.now();
      failed += await runAtOnce(lock, sources.map((from) => [to!, from]));
      ms += performance.now() - start;
      const positions = (await importDAL.listByDestination(to!)).map((i) => i.position);
      if (positions.length !== IMPORTS || positions.some((p, i) => p !== i + 1)) gaps++;

      if (round >= CROSSED_ROUNDS) continue;
      // Two folders importing each other at the same moment, 10 pairs at once.
      const folders = await newFolders(IMPORTS);
      crossedFailed += await runAtOnce(
        lock,
        folders.map((id, i) => [id, folders[i ^ 1]!]),
      );
    }
    table[name] = {
      "failed imports": `${failed} of ${ROUNDS * IMPORTS}`,
      "rounds not 1-20": `${gaps} of ${ROUNDS}`,
      "failed crossed imports": `${crossedFailed} of ${CROSSED_ROUNDS * IMPORTS}`,
      "ms per round": Math.round(ms / ROUNDS),
    };
  }
  console.table(table);
  console.log("Errors seen:", Object.fromEntries(errors));
} finally {
  await db("projects").where({ id: project.id }).delete();
  await db.destroy();
}
