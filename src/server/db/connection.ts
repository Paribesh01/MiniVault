import knex, { type Knex } from "knex";
import * as initial from "./migrations/0001_initial.js";
import * as tokenAccess from "./migrations/0002_token_access.js";
import * as auditEvents from "./migrations/0003_audit_events.js";

// Listed by hand so the same names work from src (.ts) and dist (.js).
const migrations: Record<string, Knex.Migration> = {
  "0001_initial": initial,
  "0002_token_access": tokenAccess,
  "0003_audit_events": auditEvents,
};

export const createDb = (connectionString: string, poolSize = 10) =>
  knex({
    client: "pg",
    connection: { connectionString },
    pool: { min: 0, max: poolSize },
    migrations: {
      migrationSource: {
        getMigrations: async () => Object.keys(migrations),
        getMigrationName: (name: string) => name,
        getMigration: async (name: string) => migrations[name]!,
      },
    },
  });

export type Db = Knex;
export type Tx = Knex.Transaction;
