// Added by Dhruv Pawar (2026) to EL4CTEO/fast-anything; see NOTICE. MIT OR Apache-2.0.
//
// Builds the README visuals as animated SVG, with no dependencies:
//   node docs/design/build.mjs
//
// Nothing on these pictures is typed in by hand. The terminal replays docs/assets/transcript-python.txt (a real
// run, see docs/design/README.md), the chart is computed from the committed benchmark runs in
// benchmarks/results/, and the cell grid in the banner is the Python demo's verified-line count from that
// transcript. Change the inputs, rerun this, and the pictures follow.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { median } from "../../benchmarks/lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "..");
const out = path.join(root, "docs", "assets");
fs.mkdirSync(out, { recursive: true });

// ------------------------------------------------------------------ palette and type
const C = {
  bg0: "#080c18", bg1: "#111c36", panel: "#0d1427", line: "#24324f", cell: "#1a2644",
  ink: "#e9eefc", mute: "#8d9bbd", dim: "#5d6b8f",
  teal: "#3ddbb8", violet: "#8e7dff", amber: "#ffb454", red: "#ff6b81",
};
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const svg = (w, h, title, body, css = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(title)}">\n<title>${esc(title)}</title>\n<style>\n${css}\n@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }\n</style>\n${body}\n</svg>\n`;
const write = (name, s) => { fs.writeFileSync(path.join(out, name), s); console.log("wrote docs/assets/" + name, s.length, "bytes"); };

// ------------------------------------------------------------------ inputs
const transcript = fs.readFileSync(path.join(out, "transcript-python.txt"), "utf8").split("\n");
const runs = fs.readdirSync(path.join(root, "benchmarks", "results")).filter((f) => f.endsWith(".json")).sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(root, "benchmarks", "results", f), "utf8")));
const hosts = runs[0].cases.filter((c) => c.status === "ok").map((c) => {
  const s = runs.map((r) => r.cases.find((k) => k.id === c.id)).filter((k) => k?.status === "ok").map((k) => k.bench.speedup);
  return { id: c.id, name: c.name ?? c.id, med: median(s), lo: Math.min(...s), hi: Math.max(...s) };
}).sort((a, b) => b.med - a.med);
const label = { python: "Python", ruby: "Ruby", typescript: "TypeScript (Node)", csharp: "C#", cpp: "C++", c: "C (Mandelbrot)", powershell: "PowerShell" };
const fx = (n) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)) + "x";

const lineMatch = transcript.join("\n").match(/lines: (\d+)\/(\d+) of/);
const [ranLines, allLines] = [Number(lineMatch[1]), Number(lineMatch[2])];
const py = hosts.find((h) => h.id === "python");

// ------------------------------------------------------------------ banner
function banner() {
  const W = 1280, H = 360;
  const cols = 9, rows = Math.ceil(allLines / cols), size = 34, gap = 8;
  const gx = 800, gy = (H - (rows * (size + gap) - gap)) / 2;
  const hole = 41; // the one line the Python demo never runs, drawn as a hollow cell
  let cells = "", css = `
  .t { animation: rise .9s cubic-bezier(.2,.7,.2,1) both } .s1 { animation-delay: .15s } .s2 { animation-delay: .3s } .s3 { animation-delay: .45s }
  @keyframes rise { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: none } }
  .c { fill: ${C.cell}; animation: pass 7s infinite } .h { fill: none; stroke: ${C.amber}; stroke-width: 2; animation: hole 7s infinite }
  @keyframes pass { 0%, 6% { fill: ${C.cell} } 14%, 86% { fill: ${C.teal} } 96%, 100% { fill: ${C.cell} } }
  @keyframes hole { 0%, 14% { opacity: .15 } 30%, 86% { opacity: 1 } 96%, 100% { opacity: .15 } }
  .chip { animation: rise .8s both }`;
  for (let i = 0; i < allLines; i++) {
    const x = gx + (i % cols) * (size + gap), y = gy + Math.floor(i / cols) * (size + gap);
    const delay = ((i % cols) * 0.09 + Math.floor(i / cols) * 0.13).toFixed(2);
    cells += i === hole
      ? `<rect class="h" x="${x + 1}" y="${y + 1}" width="${size - 2}" height="${size - 2}" rx="7" style="animation-delay:${delay}s"/>`
      : `<rect class="c" x="${x}" y="${y}" width="${size}" height="${size}" rx="8" style="animation-delay:${delay}s"/>`;
  }
  const chip = (x, w, big, small, d) =>
    `<g class="chip" style="animation-delay:${d}s"><rect x="${x}" y="262" width="${w}" height="58" rx="14" fill="${C.panel}" stroke="${C.line}"/>` +
    `<text x="${x + 18}" y="298" font-family="${SANS}" font-size="28" font-weight="700" fill="${C.teal}">${esc(big)}</text>` +
    `<text x="${x + 18 + big.length * 16 + 10}" y="297" font-family="${SANS}" font-size="15" fill="${C.mute}">${esc(small)}</text></g>`;
  const body = `
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.bg0}"/><stop offset="1" stop-color="${C.bg1}"/></linearGradient>
  <linearGradient id="ti" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.ink}"/><stop offset="1" stop-color="${C.teal}"/></linearGradient>
</defs>
<rect width="${W}" height="${H}" rx="22" fill="url(#bg)"/>
<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="21" fill="none" stroke="${C.line}"/>
<text class="t" x="64" y="132" font-family="${SANS}" font-size="92" font-weight="800" letter-spacing="-3" fill="url(#ti)">first-rust</text>
<text class="t s1" x="68" y="182" font-family="${SANS}" font-size="27" fill="${C.ink}">Port the slow 5% of your app to Rust.</text>
<text class="t s2" x="68" y="216" font-family="${SANS}" font-size="27" fill="${C.ink}">Prove it matches. Measure what it is worth.</text>
<text class="t s3" x="68" y="246" font-family="${MONO}" font-size="15" letter-spacing="2" fill="${C.dim}">PROFILE   PORT   PROVE   MEASURE</text>
${chip(64, 250, fx(py.med), "Python, median of 3", 0.7)}${chip(330, 250, `${ranLines}/${allLines}`, "port lines verified", 0.85)}${chip(596, 160, String(hosts.length), "hosts measured", 1.0)}
${cells}
<text x="${gx}" y="${H - 14}" font-family="${MONO}" font-size="12" fill="${C.dim}">each cell is a line of the port; hollow = never ran</text>`;
  write("banner.svg", svg(W, H, `first-rust: port the slow 5% to Rust, prove it matches, measure what it is worth`, body, css));
}

// ------------------------------------------------------------------ terminal replaying the real transcript
function terminal() {
  const width = 1000, cw = 8.4, maxChars = 104, lh = 22, top = 64, left = 28;
  const scrub = (s) => s.replace(/\/private\/tmp\/\S*?\/\.fast\//g, ".fast/");
  // the verify step only, the part this repository adds to; the full run is in the transcript file
  const all = transcript.map(scrub);
  const from = all.findIndex((l) => l.startsWith("$ fast-anything verify"));
  const next = all.findIndex((l, i) => i > from && l.startsWith("$ "));
  const lines = all.slice(from, next < 0 ? undefined : next).filter((l) => l.trim() !== "" && !/^fast-anything v/.test(l) && !/^\s+> fast-anything (enable|report)/.test(l));
  const rows = lines.map((raw) => {
    const t = raw.length > maxChars ? raw.slice(0, maxChars - 3) + "..." : raw;
    const kind = raw.startsWith("$ ") ? "cmd" : raw.startsWith("ok ") ? "ok" : raw.startsWith("! ") ? "warn" : raw.startsWith("> ") ? "step" : "out";
    return { t, kind };
  });
  const cycle = 16; // seconds
  let at = 0.8; const plan = rows.map((r) => {
    const start = at; at += r.kind === "cmd" ? 1.5 : r.kind === "step" ? 0.55 : 0.7; return { ...r, start };
  });
  const hold = cycle - 1.2;
  const pct = (s) => ((s / cycle) * 100).toFixed(2);
  let css = `.l { opacity: 0 } .ty { clip-path: inset(0 100% 0 0) } .cur { animation: blink 1s steps(1) infinite }
  @keyframes blink { 50% { opacity: 0 } }`, body = "", n = 0;
  for (const r of plan) {
    const y = top + n * lh, id = `l${n}`;
    const color = { cmd: C.ink, ok: C.teal, warn: C.amber, step: C.mute, out: "#c4cee8" }[r.kind];
    const a = pct(r.start), b = pct(r.start + (r.kind === "cmd" ? 1.1 : 0.2)), end = pct(hold);
    if (r.kind === "cmd") {
      css += `@keyframes ${id} { 0%, ${a}% { clip-path: inset(0 100% 0 0); opacity: 1 } ${b}% { clip-path: inset(0 0 0 0); opacity: 1 } ${end}% { clip-path: inset(0 0 0 0); opacity: 1 } 100% { opacity: 0 } } #${id} { opacity: 0; animation: ${id} ${cycle}s infinite }`;
      body += `<g id="${id}"><text x="${left}" y="${y}" font-family="${MONO}" font-size="14" fill="${C.violet}">$</text><text x="${left + cw * 2}" y="${y}" font-family="${MONO}" font-size="14" font-weight="600" fill="${color}" xml:space="preserve" textLength="${((r.t.length - 2) * cw).toFixed(1)}" lengthAdjust="spacingAndGlyphs">${esc(r.t.slice(2))}</text></g>`;
    } else {
      css += `@keyframes ${id} { 0%, ${a}% { opacity: 0; transform: translateY(5px) } ${b}% { opacity: 1; transform: none } ${end}% { opacity: 1 } 100% { opacity: 0 } } #${id} { opacity: 0; animation: ${id} ${cycle}s infinite }`;
      body += `<text id="${id}" x="${left}" y="${y}" font-family="${MONO}" font-size="14" fill="${color}" xml:space="preserve">${esc(r.t)}</text>`;
    }
    n++;
  }
  const H = top + n * lh + 30;
  const chrome = `<rect width="${width}" height="${H}" rx="16" fill="${C.panel}"/><rect x="1" y="1" width="${width - 2}" height="${H - 2}" rx="15" fill="none" stroke="${C.line}"/>
<rect x="1" y="1" width="${width - 2}" height="38" rx="15" fill="${C.bg1}"/><rect x="1" y="24" width="${width - 2}" height="15" fill="${C.bg1}"/>
<text x="${width / 2}" y="26" text-anchor="middle" font-family="${SANS}" font-size="13" fill="${C.mute}">fast-anything, Python fuzzy-dedupe demo (real output, excerpt)</text>`;
  write("demo.svg", svg(width, H, "Terminal replay of a real fast-anything verify --coverage and bench run on the Python demo", chrome + body, css));
}

// ------------------------------------------------------------------ speedup chart from the committed runs
function chart() {
  const W = 1000, rowH = 52, top = 92, left = 190, right = 120, bw = W - left - right;
  const H = top + hosts.length * rowH + 74, maxV = 200, x = (v) => (Math.log10(v) / Math.log10(maxV)) * bw;
  let css = `.b { transform-box: fill-box; transform-origin: left center; transform: scaleX(0); animation: grow 1.1s cubic-bezier(.2,.7,.2,1) forwards }
  @keyframes grow { to { transform: scaleX(1) } } .f { opacity: 0; animation: fade .6s forwards } @keyframes fade { to { opacity: 1 } }`;
  let body = `<rect width="${W}" height="${H}" rx="18" fill="${C.panel}"/><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="17" fill="none" stroke="${C.line}"/>
<text x="32" y="46" font-family="${SANS}" font-size="22" font-weight="700" fill="${C.ink}">Whole-app speedup, original vs Rust port</text>
<text x="32" y="68" font-family="${SANS}" font-size="14" fill="${C.mute}">median of ${runs.length} runs; the thin line is the range across runs; log scale</text>`;
  for (const t of [1, 3, 10, 30, 100]) {
    const gx = left + x(t);
    body += `<line x1="${gx}" y1="${top - 14}" x2="${gx}" y2="${top + hosts.length * rowH - 14}" stroke="${C.line}" stroke-dasharray="2 5"/><text x="${gx}" y="${top + hosts.length * rowH + 6}" text-anchor="middle" font-family="${MONO}" font-size="12" fill="${C.dim}">${t}x</text>`;
  }
  hosts.forEach((h, i) => {
    const y = top + i * rowH, w = Math.max(2, x(h.med)), d = (0.15 + i * 0.12).toFixed(2), col = i === 0 ? C.teal : C.violet;
    body += `<text x="${left - 16}" y="${y + 18}" text-anchor="end" font-family="${SANS}" font-size="16" fill="${C.ink}">${esc(label[h.id] ?? h.name)}</text>
<rect class="b" x="${left}" y="${y}" width="${w.toFixed(1)}" height="26" rx="6" fill="${col}" opacity="${i === 0 ? 1 : 0.85}" style="animation-delay:${d}s"/>
<g class="f" style="animation-delay:${(+d + 0.9).toFixed(2)}s"><line x1="${left + x(h.lo)}" y1="${y + 13}" x2="${left + x(h.hi)}" y2="${y + 13}" stroke="${C.ink}" stroke-width="2"/><line x1="${left + x(h.lo)}" y1="${y + 6}" x2="${left + x(h.lo)}" y2="${y + 20}" stroke="${C.ink}" stroke-width="2"/><line x1="${left + x(h.hi)}" y1="${y + 6}" x2="${left + x(h.hi)}" y2="${y + 20}" stroke="${C.ink}" stroke-width="2"/>
<text x="${left + Math.max(w, x(h.hi)) + 14}" y="${y + 19}" font-family="${SANS}" font-size="17" font-weight="700" fill="${C.ink}">${fx(h.med)}</text></g>`;
  });
  body += `<text x="32" y="${H - 22}" font-family="${MONO}" font-size="12" fill="${C.dim}">${esc(`${runs[0].machine.cpu}, ${runs[0].machine.cpus} cores, ${runs[0].settings.runs} rounds per run, reference ports, ${runs[0].machine.power.toLowerCase()}. Source: benchmarks/results/`)}</text>`;
  write("speedup.svg", svg(W, H, "Bar chart of whole-app speedup per host language, median of three runs with the range", body, css));
}

// ------------------------------------------------------------------ the pipeline
function pipeline() {
  const W = 1000, H = 250, n = 5, bw = 160, gap = (W - 2 * 28 - n * bw) / (n - 1);
  const steps = [
    ["Profile", "scan", "Rank functions by time and portability", false],
    ["Port", "port", "Record real calls; an agent writes the Rust", false],
    ["Prove", "verify --coverage", "Replay, hold out, count covered lines", true],
    ["Switch", "enable", "Swap it in; one variable switches it off", false],
    ["Measure", "bench / check", "Paired rounds, A/A noise, 95% interval", true],
  ];
  let css = `.p { stroke-dasharray: 6 8; animation: flow 1.2s linear infinite } @keyframes flow { to { stroke-dashoffset: -14 } }
  .box { opacity: 0; animation: up .7s cubic-bezier(.2,.7,.2,1) forwards } @keyframes up { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } }
  .glow { animation: glow 5s infinite } @keyframes glow { 0%, 100% { opacity: .35 } 50% { opacity: 1 } }`;
  let body = `<rect width="${W}" height="${H}" rx="18" fill="${C.panel}"/><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="17" fill="none" stroke="${C.line}"/>`;
  steps.forEach(([name, cmd, desc, mine], i) => {
    const x = 28 + i * (bw + gap), y = 52;
    if (i < n - 1) body += `<line class="p" x1="${x + bw + 6}" y1="${y + 56}" x2="${x + bw + gap - 6}" y2="${y + 56}" stroke="${C.dim}" stroke-width="2"/>`;
    const words = desc.split(" "), l1 = [], l2 = []; words.forEach((w) => ((l1.join(" ") + " " + w).length <= 21 && !l2.length ? l1 : l2).push(w));
    body += `<g class="box" style="animation-delay:${(0.1 + i * 0.16).toFixed(2)}s">
<rect x="${x}" y="${y}" width="${bw}" height="112" rx="14" fill="${C.bg1}" stroke="${mine ? C.teal : C.line}" stroke-width="${mine ? 2 : 1}"/>
${mine ? `<rect class="glow" x="${x - 3}" y="${y - 3}" width="${bw + 6}" height="118" rx="16" fill="none" stroke="${C.teal}" stroke-width="1" style="animation-delay:${i * 0.4}s"/>` : ""}
<text x="${x + 16}" y="${y + 34}" font-family="${SANS}" font-size="21" font-weight="700" fill="${C.ink}">${i + 1}. ${name}</text>
<text x="${x + 16}" y="${y + 58}" font-family="${MONO}" font-size="12" fill="${C.violet}">${esc(cmd)}</text>
<text x="${x + 16}" y="${y + 82}" font-family="${SANS}" font-size="13" fill="${C.mute}">${esc(l1.join(" "))}</text>
<text x="${x + 16}" y="${y + 99}" font-family="${SANS}" font-size="13" fill="${C.mute}">${esc(l2.join(" "))}</text></g>`;
  });
  body += `<rect x="28" y="196" width="14" height="14" rx="4" fill="none" stroke="${C.teal}" stroke-width="2"/><text x="52" y="208" font-family="${SANS}" font-size="14" fill="${C.mute}">extended in this repository: input statistics, line coverage, coverage gate, confidence intervals</text>`;
  write("pipeline.svg", svg(W, H, "The five steps: profile, port, prove, switch, measure", body, css));
}

banner(); terminal(); chart(); pipeline();
