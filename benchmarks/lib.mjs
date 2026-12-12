// Added by Dhruv Pawar (2026) to EL4CTEO/fast-anything; see NOTICE. MIT OR Apache-2.0.
//
// The pure parts of the benchmark suite: what to run, whether a recorded run is internally
// consistent, and how it reads as markdown. suite.mjs does the running.

/** One example app per host language, each with the reference port the project's CI already uses. */
export const CASES = [
  { id: "python", lang: "Python", dir: "fuzzy-dedupe", run: ["python3", "app.py"], probe: ["python3", "--version"], port: "lib.rs" },
  { id: "typescript", lang: "TypeScript (Node)", dir: "fuzzy-dedupe-ts", run: ["node", "app.ts"], probe: ["node", "--version"], port: "lib.rs" },
  { id: "ruby", lang: "Ruby", dir: "fuzzy-dedupe-rb", run: ["ruby", "app.rb"], probe: ["ruby", "--version"], port: "port.rs" },
  { id: "java", lang: "Java", dir: "fuzzy-dedupe-java", run: ["java", "App.java"], probe: ["java", "--version"], port: "port.rs" },
  { id: "go", lang: "Go", dir: "fuzzy-dedupe-go", run: ["go", "run", "."], probe: ["go", "version"], port: "port.rs" },
  { id: "php", lang: "PHP", dir: "fuzzy-dedupe-php", run: ["php", "app.php"], probe: ["php", "--version"], port: "port.rs" },
  { id: "csharp", lang: "C#", dir: "fuzzy-dedupe-cs", run: ["dotnet", "run", "-c", "Release"], probe: ["dotnet", "--version"], port: "port.rs" },
  { id: "r", lang: "R", dir: "fuzzy-dedupe-r", run: ["Rscript", "app.R"], probe: ["Rscript", "--version"], port: "port.rs" },
  { id: "powershell", lang: "PowerShell", dir: "fuzzy-dedupe-ps", run: ["pwsh", "-NoProfile", "app.ps1"], probe: ["pwsh", "--version"], port: "port.rs" },
  { id: "c", lang: "C", dir: "mandelbrot-c", run: ["clang", "-O2", "-ffp-contract=off", "main.c", "mandelbrot.c"], probe: ["clang", "--version"], port: "port.rs" },
  { id: "cpp", lang: "C++", dir: "fuzzy-dedupe-cpp", run: ["clang++", "-O2", "-std=c++17", "main.cpp", "fuzzy.cpp"], probe: ["clang++", "--version"], port: "port.rs" },
];

export const median = (xs) => {
  const v = [...xs].sort((a, b) => a - b);
  const n = v.length;
  return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
};

const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1);

/**
 * What is wrong with a recorded case, as sentences. The speedup and the per-side medians must follow
 * from the saved per-round wall times, so a number can't be edited without the samples noticing.
 */
export function problems(c) {
  if (c.status !== "ok") return [];
  const out = [];
  const b = c.bench;
  const rounds = b?.wall_samples ?? [];
  if (!rounds.length) return [`${c.id}: no per-round samples saved`];
  if (rounds.length !== b.runs) out.push(`${c.id}: ${rounds.length} saved rounds, but runs says ${b.runs}`);
  const sides = (i) => rounds.map((r) => r[i]);
  const checks = [
    ["speedup", median(rounds.map((r) => r[0] / r[2])), b.speedup],
    ["original median", median(sides(0)), b.before.median],
    ["rust median", median(sides(2)), b.after.median],
  ];
  for (const [name, recomputed, reported] of checks) {
    if (!close(recomputed, reported)) out.push(`${c.id}: ${name} is ${reported}, the samples give ${recomputed}`);
  }
  const ci = b.speedup_ci95;
  if (ci && !(ci[0] <= b.speedup && b.speedup <= ci[1])) out.push(`${c.id}: the 95% interval ${ci} doesn't hold the speedup ${b.speedup}`);
  if (!c.verify?.ok) out.push(`${c.id}: the port did not pass verify`);
  return out;
}

/** 1,234× / 56.7× / 3.21× : enough digits to compare, no more. */
export const times = (x) =>
  `${x >= 100 ? Math.round(x).toLocaleString("en-US") : x >= 10 ? x.toFixed(1) : x.toFixed(2)}×`;

const secs = (s) => (s >= 10 ? `${s.toFixed(1)} s` : s >= 0.1 ? `${s.toFixed(2)} s` : `${(s * 1000).toFixed(0)} ms`);

const cell = (s) => String(s).replaceAll("|", "\\|");

/** The tables for a results document, as markdown. */
export function render(doc) {
  const ok = doc.cases.filter((c) => c.status === "ok");
  const lines = [];
  const m = doc.machine;
  lines.push(
    `Measured ${doc.generated.slice(0, 10)} on ${m.cpu} (${m.cpus} logical cores, ${m.memory_gb} GB), ${m.os}. ` +
      `fast-anything ${doc.tool.version} at \`${doc.tool.commit.slice(0, 7)}\`, ${doc.tool.rustc}. ` +
      `${doc.settings.runs} measured rounds per host. Power: ${m.power}.`,
    "",
    "### Whole app, original vs. Rust port",
    "",
    "| Host | Original | With Rust | Speedup | 95% CI | A/A noise | Verdict |",
    "|---|---:|---:|---:|---:|---:|---|",
  );
  for (const c of ok) {
    const b = c.bench;
    const ci = b.speedup_ci95 ? `${times(b.speedup_ci95[0]).slice(0, -1)}–${times(b.speedup_ci95[1])}` : "n/a";
    lines.push(
      `| ${cell(c.lang)} | ${secs(b.before.median)} | ${secs(b.after.median)} | **${times(b.speedup)}** | ${ci} | ±${b.aa ? Math.max(Math.abs(b.aa.q1), Math.abs(b.aa.q3)).toFixed(1) : "?"}% | ${b.verdict ?? "n/a"} |`,
    );
  }
  lines.push("", "### What verify checked", "", "| Host | Calls passed | Recorded (distinct) | Held out | Port lines that ran | Per call, Rust vs. host |", "|---|---:|---:|---:|---:|---:|");
  for (const c of ok) {
    const v = c.verify;
    const inputs = v.coverage?.inputs;
    const l = v.coverage?.lines;
    lines.push(
      `| ${cell(c.lang)} | ${v.passed}/${v.total} | ${inputs ? `${inputs.recorded} (${inputs.distinct})` : "?"} | ${v.held_out} | ${l ? `${l.covered}/${l.total} (${l.percent}%)` : "not measured"} | ${v.micro ? times(v.micro.speedup) : "n/a"} |`,
    );
  }
  const other = doc.cases.filter((c) => c.status !== "ok");
  if (other.length) {
    lines.push("", "### Not measured", "");
    for (const c of other) lines.push(`- **${cell(c.lang)}**: ${c.status === "skipped" ? "skipped" : "failed"}, ${c.reason}`);
  }
  return lines.join("\n");
}

const BEGIN = "<!-- results:begin -->";
const END = "<!-- results:end -->";

/** `doc` with what lies between the results markers replaced by `block`. */
export function intoMarkdown(doc, block) {
  const a = doc.indexOf(BEGIN);
  const z = doc.indexOf(END);
  if (a < 0 || z < a) throw new Error(`the file needs ${BEGIN} and ${END} markers`);
  return `${doc.slice(0, a + BEGIN.length)}\n\n${block}\n\n${doc.slice(z)}`;
}
