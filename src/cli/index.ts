#!/usr/bin/env node
import { Command, Option } from "commander";
import { createApi, type Import, type Token } from "./api.js";
import { backup, restore } from "./backup.js";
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

const describeAccess = ({ access, env }: Pick<Token, "access" | "env">) =>
  `${access} access to ${env ?? "every environment"}`;

const warnAboutHidden = (imports: Import[]) => {
  for (const { source } of imports.filter((i) => i.hidden)) {
    console.error(
      `minivault: left out the secrets from ${source.env}:${source.path}, your token can't read them`,
    );
  }
};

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
    const { project, token } = await createApi(login).currentProject();
    console.log(`Logged in to ${project.name} with ${describeAccess(token)}. Saved to ${saveLogin(login)}`);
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

const tokens = program.command("tokens").description("Manage tokens (needs an owner token)");

tokens
  .command("create <name>")
  .description('Create a token, for example: tokens create "Ram\'s laptop" --env dev')
  .addOption(
    new Option("--access <level>", "read: see secrets, write: change them, owner: manage tokens")
      .choices(["read", "write", "owner"])
      .default("read"),
  )
  .option("--env <env>", "limit it to one environment")
  .action(async (name: string, options: { access: string; env?: string }) => {
    const token = await createApi(readLogin()).createToken({ name, ...options });
    const access = describeAccess({ access: options.access, env: options.env ?? null });
    console.log(`Created "${name}" with ${access}. Shown only this once:\n\n${token}\n`);
  });

tokens
  .command("list")
  .description("Show token names and what each one can do")
  .action(async () => {
    const found = await createApi(readLogin()).listTokens();
    const width = Math.max(...found.map((t) => t.name.length));
    for (const token of found) console.log(`${token.name.padEnd(width)}  ${describeAccess(token)}`);
  });

tokens
  .command("cancel <name>")
  .description("Stop a token from working")
  .action(async (name: string) => {
    const api = createApi(readLogin());
    const token = (await api.listTokens()).find((t) => t.name === name);
    if (!token) throw new Error(`There is no token named "${name}"`);
    await api.cancelToken(token.id);
    console.log(`Cancelled "${name}". Change any secrets it could read if it was leaked.`);
  });

program
  .command("audit")
  .description("Show who did what, newest first (needs an owner token)")
  .option("--key <KEY>", "only events about this secret")
  .option("--limit <number>", "how many events to show, up to 200", "50")
  .action(async (options: { limit: string; key?: string }) => {
    const events = await createApi(readLogin()).listAudit(options);
    if (events.length === 0) return console.log("Nothing recorded yet");
    for (const { at, token, action, env, path, keys, detail } of events) {
      const place = env && `${env}:${path}`;
      const parts = [new Date(at).toLocaleString(), token, action, place, keys.join(", "), detail];
      console.log(parts.filter(Boolean).join("  "));
    }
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
    const existing = (await api.listSecrets(location, false)).secrets.find(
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
    const { secrets: found, imports } = await createApi(readLogin()).listSecrets(location, false);
    warnAboutHidden(imports);
    if (found.length === 0) return console.log("No secrets here yet");
    const width = Math.max(...found.map((s) => s.key.length));
    for (const { key, version, importedFrom: from } of found) {
      const source = from ? `  from ${from.env}:${from.path}` : "";
      console.log(`${key.padEnd(width)}  ********  v${version}${source}`);
    }
  });

program
  .command("backup [file]")
  .description("Save the encrypted database to a file (run it in MiniVault's folder on the server)")
  .action(async (file?: string) => {
    console.log(`Saved ${await backup(file)}`);
    console.log("It does not include the master key. Keep a copy of .env in a different place.");
  });

program
  .command("restore <file>")
  .description("Replace everything with a backup (run it in MiniVault's folder on the server)")
  .option("--yes", "don't ask first")
  .action(async (file: string, { yes = false }: { yes?: boolean }) => {
    await restore(file, yes);
    console.log("Restored. Now restart MiniVault, so it can update an older backup if needed.");
  });

withLocation(program.command("run <command...>"))
  .description("Run an app with its secrets: minivault run --env dev -- npm start")
  .passThroughOptions()
  .action(async (command: string[], location: LocationOptions) => {
    const { secrets: found, imports } = await createApi(readLogin()).listSecrets(location, true);
    warnAboutHidden(imports);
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
