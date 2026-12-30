import type { Knex } from "knex";

export const up = async (knex: Knex) => {
  await knex.schema.alterTable("environments", (t) => {
    // Lets the foreign key below prove that a token's environment is in its own project.
    t.unique(["id", "project_id"], { indexName: "environments_id_project_unique" });
  });
  await knex.schema.alterTable("api_tokens", (t) => {
    // Tokens made before this could do everything, so they become owners.
    t.text("name").notNullable().defaultTo("Owner");
    t.text("access").notNullable().defaultTo("owner");
    // Empty means every environment.
    t.uuid("environment_id");
    t.unique(["project_id", "name"], { indexName: "api_tokens_project_name_unique" });
    t.foreign(["environment_id", "project_id"], "api_tokens_environment_same_project_fk")
      .references(["id", "project_id"])
      .inTable("environments")
      .onDelete("CASCADE");
    t.check("access IN ('read', 'write', 'owner')", [], "api_tokens_access_known");
    t.check(
      "access <> 'owner' OR environment_id IS NULL",
      [],
      "api_tokens_owner_not_limited",
    );
  });
  // The defaults were only for old rows. New tokens must say what they can do.
  await knex.raw(
    "ALTER TABLE api_tokens ALTER COLUMN name DROP DEFAULT, ALTER COLUMN access DROP DEFAULT",
  );
};

export const down = async (knex: Knex) => {
  await knex.schema.alterTable("api_tokens", (t) => {
    t.dropColumns("name", "access", "environment_id");
  });
  await knex.schema.alterTable("environments", (t) => {
    t.dropUnique(["id", "project_id"], "environments_id_project_unique");
  });
};
