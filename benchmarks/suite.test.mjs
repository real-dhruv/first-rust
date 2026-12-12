// Added by Dhruv Pawar (2026) to EL4CTEO/fast-anything; see NOTICE. MIT OR Apache-2.0.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CASES, intoMarkdown, median, problems, render, times } from "./lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

/** A recorded case whose numbers follow from its samples: [original, A/A control, rust] per round. */
const sampleCase = (over = {}) => {
  const wall_samples = [
    [10.0, 10.1, 0.1],
    [10.2, 10.0, 0.1],
    [9.8, 9.9, 0.2],
    [10.4, 10.2, 0.1],
    [10.0, 10.0, 0.125],
  ];
  return {
    id: "python",
    lang: "Python",
    status: "ok",
    command: ["python3", "app.py"],
    verify: {
      ok: true,
      total: 33,
      passed: 33,
      held_out: 0,
      micro: { speedup: 1100 },
      coverage: { inputs: { recorded: 5, distinct: 4 }, lines: { covered: 62, total: 63, percent: 98.4 } },
    },
    bench: {
      runs: 5,
      wall_samples,
      speedup: median(wall_samples.map((r) => r[0] / r[2])),
      before: { median: median(wall_samples.map((r) => r[0])) },
      after: { median: median(wall_samples.map((r) => r[2])) },
      speedup_ci95: [80, 104],
      aa: { q1: -0.5, q3: 0.9 },
      verdict: "faster",
    },
    ...over,
  };
};

const doc = (cases) => ({
  generated: "2026-12-12T10:00:00Z",
  machine: { cpu: "Test CPU", cpus: 8, memory_gb: 16, os: "TestOS", power: "AC Power" },
  tool: { version: "1.8.2", commit: "abcdef0123456", rustc: "rustc 1.100.1" },
  settings: { runs: 5 },
  cases,
});

test("median of odd and even lengths, whatever the order", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([7]), 7);
});

test("a consistent case has no problems", () => {
  assert.deepEqual(problems(sampleCase()), []);
});

test("a hand-edited speedup is caught by the samples", () => {
  const c = sampleCase();
  c.bench.speedup = 116;
  assert.match(problems(c).join("\n"), /speedup is 116, the samples give/);
});

test("edited medians are caught on either side", () => {
  const a = sampleCase();
  a.bench.before.median = 4.91;
  assert.match(problems(a).join("\n"), /original median/);
  const b = sampleCase();
  b.bench.after.median = 0.042;
  assert.match(problems(b).join("\n"), /rust median/);
});

test("saved rounds must match the number of runs", () => {
  const c = sampleCase();
  c.bench.runs = 15;
  assert.match(problems(c).join("\n"), /5 saved rounds, but runs says 15/);
});

test("a result without samples can't be traced", () => {
  const c = sampleCase();
  delete c.bench.wall_samples;
  assert.match(problems(c).join("\n"), /no per-round samples/);
});

test("the interval must hold the speedup", () => {
  const c = sampleCase();
  c.bench.speedup_ci95 = [1, 2];
  assert.match(problems(c).join("\n"), /95% interval/);
});

test("a port that failed verify can't back a benchmark", () => {
  const c = sampleCase();
  c.verify.ok = false;
  assert.match(problems(c).join("\n"), /did not pass verify/);
});

test("skipped and failed cases carry no numbers to check", () => {
  assert.deepEqual(problems({ id: "go", status: "skipped", reason: "go isn't installed" }), []);
  assert.deepEqual(problems({ id: "php", status: "error", reason: "boom" }), []);
});

test("speedups print with enough digits to compare", () => {
  assert.equal(times(1234.5), "1,235×");
  assert.equal(times(116.4), "116×");
  assert.equal(times(56.78), "56.8×");
  assert.equal(times(3.214), "3.21×");
});

test("the report has the machine, the numbers, the coverage and what was skipped", () => {
  const md = render(doc([sampleCase(), { id: "go", lang: "Go", status: "skipped", reason: "go isn't installed" }]));
  assert.match(md, /Test CPU \(8 logical cores, 16 GB\)/);
  assert.match(md, /abcdef0/);
  assert.match(md, /\| Python \| 10\.0 s \| 0\.10 s \| \*\*\d+(\.\d+)?×\*\* \|/);
  assert.match(md, /80\.0–104×/);
  assert.match(md, /62\/63 \(98\.4%\)/);
  assert.match(md, /5 \(4\)/);
  assert.match(md, /\*\*Go\*\*: skipped, go isn't installed/);
});

test("a pipe in a name can't break a table row", () => {
  const md = render(doc([sampleCase({ lang: "A|B" })]));
  assert.match(md, /A\\\|B/);
});

test("results go between the markers and nowhere else", () => {
  const page = "# Title\n\n<!-- results:begin -->\nold\n<!-- results:end -->\n\ntail\n";
  const out = intoMarkdown(page, "NEW");
  assert.match(out, /^# Title\n\n<!-- results:begin -->\n\nNEW\n\n<!-- results:end -->\n\ntail\n$/);
  assert.equal(intoMarkdown(out, "NEW"), out, "rendering twice changes nothing");
  assert.throws(() => intoMarkdown("no markers", "x"), /markers/);
});

test("every case in the table is an example that exists, with its reference port", () => {
  const ids = new Set();
  for (const c of CASES) {
    assert.ok(!ids.has(c.id), `${c.id} twice`);
    ids.add(c.id);
    const dir = path.join(here, "..", "examples", c.dir);
    assert.ok(fs.existsSync(path.join(dir, "reference", c.port)), `${c.dir}/reference/${c.port}`);
    const files = fs.readdirSync(dir);
    const runsAFile = c.run.slice(1).some((a) => a === "." || files.includes(a)) || files.some((f) => f.endsWith(".csproj"));
    assert.ok(runsAFile, `${c.dir} has nothing that \`${c.run.join(" ")}\` runs`);
  }
});
