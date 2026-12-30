import { createInterface } from "node:readline";
import { Writable } from "node:stream";

// Asks for a token without showing it. Also works with piped input.
export const askHidden = (question: string): Promise<string> =>
  new Promise((resolve, reject) => {
    process.stderr.write(question);
    const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
    const input = createInterface({
      input: process.stdin,
      output: silent,
      terminal: process.stdin.isTTY ?? false,
    });
    let answer: string | undefined;
    input.once("line", (line) => {
      answer = line.trim();
      input.close();
    });
    input.once("close", () => {
      process.stderr.write("\n");
      if (answer) resolve(answer);
      else reject(new Error("Nothing was entered"));
    });
  });
