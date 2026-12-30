#!/usr/bin/env node
import { Command } from "commander";
import { createApi } from "./api.js";
import { readLogin, saveLogin } from "./login-file.js";
import { askHidden } from "./prompt.js";
import { runWithSecrets } from "./run.js";

type LocationOptions = { env: string; path: string };

const program = new Command("minivault").description(
  "A small secrets manager. Learning project: do not store real secrets in it.",
);
// Lets "run" leave every option after the command name to the app.
program.enablePositionalOptions();

const withLocation = (command: Command) =>
  command
    .requiredOption("--env <env>", "environment: dev, staging or prod")
    .option("--path <path>", "folder path", "/");

const checkServer = (server: string) => {
  if (!URL.canParse(server) || !/^https?:$/.test(new URL(server).protocol)) {
    throw new Error(`"${server}" is not a valid address. Example: http://localhost:4000`);
  }
};

program
  .command("login")
  .description("Save the server address and token")
  .option("--server <url>", "server address", "http://localhost:4000")
  .action(async ({ server }: { server: string }) => {
    checkServer(server);
    const login = { server, token: await askHidden("Project token: ") };
    const { project } = await createApi(login).currentProject();
    console.log(`Logged in to ${project.name}. Saved to ${saveLogin(login)}`);
  });

program
  .command("projects")
  .description("Create projects")
  .command("create <name>")
  .description("Create a project and show its token (needs the admin token)")
  .option("--server <url>", "server address", "http://localhost:4000")
  .action(async (name: string, { server }: { server: string }) => {
    checkServer(server);
    const adminToken = await askHidden("Admin token (ADMIN_TOKEN in the server's .env): ");
    const { project, token } = await createApi({ server, token: adminToken }).createProject(name);
    console.log(`Created ${project.name}. Its token, shown only this once:\n\n${token}\n`);
    console.log('Keep it safe, then run "minivault login" and paste it.');
  });

const secrets = program.command("secrets").description("Set and list secrets");

withLocation(secrets.command("set <KEY=value>"))
  .description("Create or update a secret")
  .action(async (pair: string, location: LocationOptions) => {
    const split = pair.indexOf("=");
    if (split < 1) throw new Error("Write it as KEY=value");
    const [key, value] = [pair.slice(0, split), pair.slice(split + 1)];

    const api = createApi(readLogin());
    // An imported secret belongs to another folder, so setting it here creates an override.
    const existing = (await api.listSecrets(location, false)).find(
      (s) => s.key === key && !s.importedFrom,
    );
    const { secret } = existing
      ? await api.updateSecret(existing.id, value)
      : await api.createSecret(location, key, value);
    console.log(`${existing ? "Updated" : "Created"} ${key} (version ${secret.version})`);
  });

withLocation(secrets.command("list"))
  .description("Show key names, with values hidden")
  .action(async (location: LocationOptions) => {
    const found = await createApi(readLogin()).listSecrets(location, false);
    if (found.length === 0) return console.log("No secrets here yet");
    const width = Math.max(...found.map((s) => s.key.length));
    for (const { key, version, importedFrom: from } of found) {
      const source = from ? `  from ${from.env}:${from.path}` : "";
      console.log(`${key.padEnd(width)}  ********  v${version}${source}`);
    }
  });

withLocation(program.command("run <command...>"))
  .description("Run an app with its secrets: minivault run --env dev -- npm start")
  .passThroughOptions()
  .action(async (command: string[], location: LocationOptions) => {
    const found = await createApi(readLogin()).listSecrets(location, true);
    console.error(`minivault: starting with ${found.length} secrets from ${location.env}`);
    process.exitCode = await runWithSecrets(
      command,
      Object.fromEntries(found.map((s) => [s.key, s.value!])),
    );
  });

try {
  await program.parseAsync();
} catch (error) {
  console.error(`minivault: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}
