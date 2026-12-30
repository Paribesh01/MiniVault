import { spawn } from "node:child_process";
import { constants } from "node:os";

// Starts the command with the secrets in its environment and returns its exit code.
// The secrets only pass through memory: from the server, to here, to the app.
export const runWithSecrets = (command: string[], secrets: Record<string, string>) =>
  new Promise<number>((resolve, reject) => {
    const [program, ...args] = command as [string, ...string[]];
    const child = spawn(program, args, {
      stdio: "inherit",
      env: { ...process.env, ...secrets },
    });

    // Stay alive until the app has stopped, so its exit code can be passed on.
    for (const signal of ["SIGTERM", "SIGHUP", "SIGINT"] as const) {
      process.on(signal, () => {
        // In a terminal, Ctrl+C already reaches the app directly.
        if (signal === "SIGINT" && process.stdin.isTTY) return;
        child.kill(signal);
      });
    }

    child.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        console.error(`minivault: command not found: ${program}`);
        resolve(127);
      } else if (error.code === "EACCES") {
        console.error(`minivault: permission denied: ${program}`);
        resolve(126);
      } else reject(error);
    });
    // Shells report "killed by signal n" as 128 + n.
    child.once("exit", (code, signal) => resolve(code ?? 128 + constants.signals[signal!]));
  });
