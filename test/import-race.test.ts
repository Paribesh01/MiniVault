import { describe, expect, it } from "vitest";
import { startApp } from "./helpers.js";

// Enough connections for all 20 requests to be inside their transaction at once.
const { newProject } = startApp(20);
const numbers = Array.from({ length: 20 }, (_, i) => i + 1);

describe("20 different imports into one folder at the same time", () => {
  // One run plus 49 repeats: it has to pass 50 times in a row.
  it("all succeed, with positions 1 to 20 and no gaps", { repeats: 49 }, async () => {
    const { api } = await newProject();
    await Promise.all(numbers.map((n) => api("POST", "/folders", { env: "dev", name: `f${n}` })));

    const results = await Promise.all(
      numbers.map((n) => api("POST", "/imports", { env: "dev", sourceEnv: "dev", sourcePath: `/f${n}` })),
    );

    const statuses = Object.groupBy(results, (r) => String(r.status));
    const counts = Object.entries(statuses).map(([status, rs]) => `${rs!.length} x ${status}`);
    expect(counts).toEqual(["20 x 201"]);
    const { body } = await api("GET", "/secrets?env=dev");
    expect(body.imports.map((i: { position: number }) => i.position)).toEqual(numbers);
  });
});
