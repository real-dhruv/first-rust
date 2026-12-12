// Added by Dhruv Pawar (2026) to EL4CTEO/fast-anything; see NOTICE. MIT OR Apache-2.0.
// Between-run spread: node benchmarks/spread.mjs RUN1.json RUN2.json ... (the same suite, run again).
// The 95% CI inside one run only covers that run's rounds; this shows how far whole runs disagree.
import fs from "node:fs";
import { median } from "./lib.mjs";

const docs = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
if (docs.length < 2) { console.error("usage: spread.mjs RUN1.json RUN2.json [...]"); process.exit(2); }
const x = (n) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)) + "×";
const rows = [];
for (const c of docs[0].cases.filter((c) => c.status === "ok")) {
  const s = docs.map((d) => d.cases.find((k) => k.id === c.id)).filter((k) => k?.status === "ok").map((k) => k.bench.speedup);
  rows.push(`| ${c.name ?? c.id} | ${s.map(x).join(", ")} | **${x(median(s))}** | ${x(Math.min(...s))}–${x(Math.max(...s))} | ${((Math.max(...s) / Math.min(...s) - 1) * 100).toFixed(0)}% |`);
}
console.log(`| Host | Each run | Median of ${docs.length} | Range | Max/min − 1 |\n|---|---|---:|---:|---:|\n${rows.join("\n")}`);
