import type { Knex } from "knex";

export const up = async (knex: Knex) => {
  await knex.schema.createTable("projects", (t) => {
    t.uuid("id").primary().defaultTo(knex.fn.uuid());
    t.text("name").notNullable();
    t.text("slug").notNullable().unique({ indexName: "projects_slug_unique" });
    // The project key, encrypted with the master key.
    t.binary("key_ciphertext").notNullable();
    t.binary("key_iv").notNullable();
    t.binary("key_auth_tag").notNullable();
    t.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable("environments", (t) => {
    t.uuid("id").primary().defaultTo(knex.fn.uuid());
    t.uuid("project_id").notNullable().references("projects.id").onDelete("CASCADE");
    t.text("name").notNullable();
    t.text("slug").notNullable();
    t.integer("position").notNullable();
    t.unique(["project_id", "slug"], { indexName: "environments_project_slug_unique" });
  });

  await knex.schema.createTable("folders", (t) => {
    t.uuid("id").primary().defaultTo(knex.fn.uuid());
    t.uuid("environment_id").notNullable().references("environments.id").onDelete("CASCADE");
    t.uuid("parent_id");
    t.text("name").notNullable();
    t.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
    t.unique(["parent_id", "name"], { indexName: "folders_parent_name_unique" });
    // Lets the composite foreign key below prove that a parent is in the same environment.
    t.unique(["id", "environment_id"], { indexName: "folders_id_environment_unique" });
    t.foreign(["parent_id", "environment_id"], "folders_parent_same_environment_fk")
      .references(["id", "environment_id"])
      .inTable("folders")
      .onDelete("CASCADE");
    t.check("(parent_id IS NULL) = (name = '/')", [], "folders_only_root_is_slash");
  });
  // The NULL trap: UNIQUE (parent_id, name) treats two NULL parents as different,
  // so it would allow two roots. This index allows one root per environment.
  await knex.raw(
    "CREATE UNIQUE INDEX folders_one_root_unique ON folders (environment_id) WHERE parent_id IS NULL",
  );

  await knex.schema.createTable("secrets", (t) => {
    t.uuid("id").primary().defaultTo(knex.fn.uuid());
    t.uuid("folder_id").notNullable().references("folders.id").onDelete("CASCADE");
    t.text("key").notNullable();
    t.integer("current_version").notNullable().defaultTo(1);
    t.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
    t.timestamp("updated_at").notNullable().defaultTo(knex.fn.now());
    t.unique(["folder_id", "key"], { indexName: "secrets_folder_key_unique" });
  });

  await knex.schema.createTable("secret_versions", (t) => {
    t.uuid("id").primary().defaultTo(knex.fn.uuid());
    t.uuid("secret_id").notNullable().references("secrets.id").onDelete("CASCADE");
    t.integer("version").notNullable();
    t.binary("ciphertext").notNullable();
    t.binary("iv").notNullable();
    t.binary("auth_tag").notNullable();
    t.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
    t.unique(["secret_id", "version"], { indexName: "secret_versions_secret_version_unique" });
  });

  await knex.schema.createTable("secret_imports", (t) => {
    t.uuid("id").primary().defaultTo(knex.fn.uuid());
    t.uuid("destination_folder_id").notNullable().references("folders.id").onDelete("CASCADE");
    t.uuid("source_folder_id").notNullable().references("folders.id").onDelete("CASCADE").index();
    t.integer("position").notNullable();
    t.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
    t.unique(["destination_folder_id", "position"], { indexName: "secret_imports_position_unique" });
    t.unique(["destination_folder_id", "source_folder_id"], {
      indexName: "secret_imports_source_unique",
    });
    t.check("destination_folder_id <> source_folder_id", [], "secret_imports_not_self");
  });

  await knex.schema.createTable("api_tokens", (t) => {
    t.uuid("id").primary().defaultTo(knex.fn.uuid());
    t.uuid("project_id").notNullable().references("projects.id").onDelete("CASCADE").index();
    t.binary("token_hash").notNullable().unique({ indexName: "api_tokens_hash_unique" });
    t.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
  });
};

export const down = async (knex: Knex) => {
  for (const table of [
    "api_tokens",
    "secret_imports",
    "secret_versions",
    "secrets",
    "folders",
    "environments",
    "projects",
  ]) {
    await knex.schema.dropTable(table);
  }
};
