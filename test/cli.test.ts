import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN_TOKEN, startApp } from "./helpers.js";

const { app, newProject } = startApp();

// The CLI runs as a real process with its own home folder.
const home = mkdtempSync(join(tmpdir(), "minivault-test-"));
afterAll(() => rmSync(home, { recursive: true }));

const start = (args: string[]) =>
  spawn(process.execPath, ["--import", "tsx", resolve("src/cli/index.ts"), ...args], {
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
const minivault = async (args: string[], input = "") => {
  const child = start(args);
  let out = "";
  let err = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (err += chunk));
  child.stdin.end(input);
  const code = await new Promise<number | null>((done) => child.once("close", done));
  return { code, out, err };
};
const printEnv = (key: string) => ["node", "-e", `console.log(process.env.${key})`];

describe("CLI", () => {
  let server: string;
  let project: Awaited<ReturnType<typeof newProject>>;

  beforeAll(async () => {
    server = await app.listen({ port: 0, host: "127.0.0.1" });
    project = await newProject();
    expect((await minivault(["secrets", "list", "--env", "dev"])).err).toContain("Not logged in");
    const login = await minivault(["login", "--server", server], `${project.token}\n`);
    expect(login).toMatchObject({ code: 0 });
    expect(login.out + login.err).not.toContain(project.token);
    await minivault(["secrets", "set", "GREETING=hello=world", "--env", "dev"]);
  });

  it("saves the login so only you can read it", () => {
    expect(statSync(join(home, ".minivault/config.json")).mode & 0o777).toBe(0o600);
  });

  it("refuses a wrong token", async () => {
    const result = await minivault(["login", "--server", server], "wrong\n");
    expect(result).toMatchObject({ code: 1 });
    expect(result.err).toContain("Unknown or cancelled project token");
  });

  it("creates a project whose token works, without touching the saved login", async () => {
    const create = ["projects", "create", `CLI ${randomUUID()}`, "--server", server];
    const before = readFileSync(join(home, ".minivault/config.json"), "utf8");
    const { code, out } = await minivault(create, `${ADMIN_TOKEN}\n`);
    expect(code).toBe(0);
    const token = /^mv_\S+$/m.exec(out)![0];
    const current = await fetch(`${server}/projects/current`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(current.status).toBe(200);
    expect(readFileSync(join(home, ".minivault/config.json"), "utf8")).toBe(before);
    expect((await minivault(create, "wrong\n")).err).toContain("needs the admin token");
  });

  it("creates, updates and lists secrets without showing values", async () => {
    const set = (pair: string) => minivault(["secrets", "set", pair, "--env", "staging"]);
    expect((await set("KEY=one")).out).toContain("Created KEY (version 1)");
    expect((await set("KEY=two")).out).toContain("Updated KEY (version 2)");
    const { out } = await minivault(["secrets", "list", "--env", "staging"]);
    expect(out).toContain("KEY");
    expect(out).not.toContain("two");
  });

  it("overrides an imported secret instead of changing the original", async () => {
    await project.api("POST", "/folders", { env: "prod", name: "app" });
    await project.api("POST", "/secrets", { env: "prod", key: "SHARED", value: "original" });
    await project.api("POST", "/imports", { env: "prod", path: "/app", sourceEnv: "prod" });
    const args = ["secrets", "set", "SHARED=mine", "--env", "prod", "--path", "/app"];
    expect((await minivault(args)).out).toContain("Created SHARED");
    const root = await project.api("GET", "/secrets?env=prod&values=true");
    expect(root.body.secrets[0].value).toBe("original");
  });

  it("runs a command with the secrets and writes none of them to disk", async () => {
    const result = await minivault(["run", "--env", "dev", "--", ...printEnv("GREETING")]);
    expect(result).toMatchObject({ code: 0, out: "hello=world\n" });
    expect(readdirSync(home, { recursive: true }).sort()).toEqual([
      ".minivault",
      join(".minivault", "config.json"),
    ]);
    expect(readFileSync(join(home, ".minivault/config.json"), "utf8")).not.toContain("hello");
  });

  it("creates, lists and cancels limited tokens", async () => {
    await project.api("POST", "/imports", { env: "dev", sourceEnv: "staging" });
    const create = ["tokens", "create", "Ram's laptop", "--env", "dev"];
    const { out } = await minivault(create);
    expect(out).toContain("read access to dev");
    const token = /^mv_\S+$/m.exec(out)![0];
    expect((await minivault(["tokens", "list"])).out).toMatch(/Ram's laptop\s+read access to dev/);

    // Log in as Ram, look around, then log back in as the owner.
    const asRam = await minivault(["login", "--server", server], `${token}\n`);
    expect(asRam.out).toContain("read access to dev");
    const run = await minivault(["run", "--env", "dev", "--", ...printEnv("GREETING")]);
    expect(run.out).toBe("hello=world\n");
    expect(run.err).toContain("left out the secrets from staging:/");
    const set = await minivault(["secrets", "set", "A=b", "--env", "dev"]);
    expect(set).toMatchObject({ code: 1 });
    expect(set.err).toContain("needs a token with write access");
    await minivault(["login", "--server", server], `${project.token}\n`);

    const audit = await minivault(["audit", "--key", "GREETING"]);
    expect(audit.out).toMatch(/Ram's laptop  secret\.read  dev:\/  GREETING/);
    expect(audit.out).not.toContain("hello=world");

    expect((await minivault(["tokens", "cancel", "Ram's laptop"])).code).toBe(0);
    expect((await minivault(["login", "--server", server], `${token}\n`)).code).toBe(1);
    expect((await minivault(["tokens", "cancel", "nobody"])).err).toContain("no token named");
  });

  it("passes the exit code back", async () => {
    const run = (...command: string[]) => minivault(["run", "--env", "dev", "--", ...command]);
    expect((await run("node", "-e", "process.exit(7)")).code).toBe(7);
    expect((await run("node", "-e", "process.kill(process.pid, 'SIGKILL')")).code).toBe(137);
    expect((await run("no-such-command")).code).toBe(127);
  });

  it("passes SIGTERM to the app and waits for it", async () => {
    const script =
      "process.on('SIGTERM', () => process.exit(5)); setInterval(() => {}, 1000); console.log('up')";
    const child = start(["run", "--env", "dev", "--", "node", "-e", script]);
    await new Promise((done) => child.stdout.once("data", done));
    child.kill("SIGTERM");
    expect(await new Promise((done) => child.once("close", done))).toBe(5);
  });

  it("does not start the app when secrets can't be read", async () => {
    const result = await minivault(["run", "--env", "nope", "--", "node", "-e", "console.log(1)"]);
    expect(result).toMatchObject({ code: 1, out: "" });
    expect(result.err).toContain('Environment "nope" not found');
  });
});
