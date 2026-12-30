import type { Knex } from "knex";

export const up = async (knex: Knex) => {
  await knex.schema.createTable("audit_events", (t) => {
    // Counts up, so it also gives the order.
    t.specificType("id", "bigint GENERATED ALWAYS AS IDENTITY").primary();
    t.uuid("project_id").notNullable().references("projects.id").onDelete("CASCADE");
    // A copy of the name, not a link, so events stay readable after a token is cancelled.
    t.text("token_name").notNullable();
    t.text("action").notNullable();
    t.text("env");
    t.text("path");
    t.specificType("keys", "text[]").notNullable().defaultTo("{}");
    t.text("detail");
    t.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
    t.index(["project_id", "id"]);
  });
};

export const down = async (knex: Knex) => {
  await knex.schema.dropTable("audit_events");
};
