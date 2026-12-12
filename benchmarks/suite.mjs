#!/usr/bin/env node
// Added by Dhruv Pawar (2026) to EL4CTEO/fast-anything; see NOTICE. MIT OR Apache-2.0.
//
//   node benchmarks/suite.mjs run [--runs 15] [--only python,ruby] [--bin PATH] [--out FILE]
//   node benchmarks/suite.mjs check FILE        every number follows from the saved per-round times
//   node benchmarks/suite.mjs render FILE [--into BENCHMARKS.md]
//
// `run` copies each example in benchmarks/lib.mjs to a temp folder, ports its hot function with the
// reference port the example ships (no coding agent: the same files CI uses, so a run is repeatable),
// verifies it with line coverage, switches it on and times the whole app with `fast-anything bench`.
// Hosts whose runtime isn't installed are recorded as skipped, with the reason.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CASES, intoMarkdown, problems, render } from "./lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parse(argv) {
  const [cmd = "run", ...rest] = argv;
  const o = { cmd, runs: 15, only: null, bin: path.join(root, "target", "release", "fast-anything"), out: null, into: null, files: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--runs") o.runs = Number(rest[++i]);
    else if (a === "--only") o.only = rest[++i].split(",");
    else if (a === "--bin") o.bin = path.resolve(rest[++i]);
    else if (a === "--out") o.out = path.resolve(rest[++i]);
    else if (a === "--into") o.into = path.resolve(rest[++i]);
    else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else o.files.push(a);
  }
  if (!Number.isInteger(o.runs) || o.runs < 3) throw new Error("--runs takes a whole number, at least 3");
  return o;
}

const home = os.homedir();
const tmp = fs.realpathSync(os.tmpdir());
/** Paths in saved output name neither the user nor their temp folders. */
const clean = (s) => s.replaceAll(tmp, "$TMP").replaceAll(os.tmpdir(), "$TMP").replaceAll(home, "~");
const tail = (s, n = 12) => clean(s.trim().split("\n").slice(-n).join("\n"));

function sh(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28, timeout: 3_600_000, ...options });
  return { ok: r.status === 0, status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", error: r.error };
}
const first = (cmd, args) => {
  const r = sh(cmd, args);
  return r.ok ? r.stdout.trim().split("\n")[0] : null;
};

function machine() {
  const mac = process.platform === "darwin";
  const cpus = os.cpus();
  const power = mac ? first("pmset", ["-g", "batt"])?.match(/'(.*)'/)?.[1] : null;
  return {
    cpu: (mac && first("sysctl", ["-n", "machdep.cpu.brand_string"])) || cpus[0]?.model || "unknown CPU",
    cpus: cpus.length,
    memory_gb: Math.round(os.totalmem() / 2 ** 30),
    os: mac ? `macOS ${first("sw_vers", ["-productVersion"])}, ${os.arch()}` : `${os.type()} ${os.release()}, ${os.arch()}`,
    power: power ?? "unknown",
    load_before: os.loadavg().map((x) => Number(x.toFixed(2))),
  };
}

/** Homebrew installs .NET under libexec and leaves DOTNET_ROOT unset, which the .NET hosts need. */
function dotnetRoot() {
  if (process.env.DOTNET_ROOT) return null;
  const found = sh("sh", ["-c", "command -v dotnet"]);
  if (!found.ok) return null;
  const bin = path.dirname(fs.realpathSync(found.stdout.trim()));
  return [bin, path.join(bin, "..", "libexec")].map((d) => path.resolve(d)).find((d) => fs.existsSync(path.join(d, "host", "fxr"))) ?? null;
}

class StepError extends Error {}

function runCase(c, o, env) {
  const probe = sh(c.probe[0], c.probe.slice(1));
  if (!probe.ok) {
    return { id: c.id, lang: c.lang, status: "skipped", reason: `\`${c.probe.join(" ")}\` fails here, so ${c.probe[0]} isn't installed` };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `fa-suite-${c.id}-`));
  try {
    fs.cpSync(path.join(root, "examples", c.dir), dir, {
      recursive: true,
      filter: (src) => !/[\\/](\.fast|target|bin|obj|__pycache__)$/.test(src),
    });
    const step = (name, args) => {
      const r = sh(o.bin, ["-C", dir, "--json", ...args], { env });
      if (!r.ok) throw new StepError(`${name} failed: ${tail(r.stderr || r.stdout)}`);
      try {
        return JSON.parse(r.stdout);
      } catch {
        throw new StepError(`${name} printed something other than JSON: ${tail(r.stdout, 4)}`);
      }
    };
    step("scan", ["scan", "--", ...c.run]);
    const port = step("port", ["port"]);
    fs.copyFileSync(path.join(dir, "reference", c.port), port.lib_rs);
    const v = step("verify", ["verify", "--coverage"]);
    step("enable", ["enable"]);
    const bench = step("bench", ["bench", "--runs", String(o.runs)]);
    step("disable", ["disable"]);
    const { ok, total, passed, derived, edges, held_out, micro, coverage } = v;
    return {
      id: c.id,
      lang: c.lang,
      status: "ok",
      command: c.run,
      runtime: probe.stdout.trim().split("\n")[0],
      verify: { ok, total, passed, derived, edges, held_out, micro, coverage },
      bench,
    };
  } catch (e) {
    if (!(e instanceof StepError)) throw e;
    return { id: c.id, lang: c.lang, status: "error", reason: e.message };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function run(o) {
  if (!fs.existsSync(o.bin)) throw new Error(`${o.bin} not found: cargo build --release first`);
  const toolchain = /channel\s*=\s*"([^"]+)"/.exec(fs.readFileSync(path.join(root, "rust-toolchain.toml"), "utf8"))?.[1];
  const dotnet = dotnetRoot();
  const env = { ...process.env, ...(toolchain ? { RUSTUP_TOOLCHAIN: toolchain } : {}), ...(dotnet ? { DOTNET_ROOT: dotnet } : {}) };
  const dirty = sh("git", ["status", "--porcelain"], { cwd: root }).stdout.trim() !== "";
  const doc = {
    schema: 1,
    generated: new Date().toISOString(),
    machine: machine(),
    tool: {
      version: first(o.bin, ["--version"])?.replace("fast-anything ", ""),
      commit: `${first("git", ["-C", root, "rev-parse", "HEAD"])}${dirty ? "+dirty" : ""}`,
      rustc: first("rustc", ["--version"]) && sh("rustc", ["--version"], { env, cwd: root }).stdout.trim(),
    },
    settings: { runs: o.runs, toolchain },
    cases: [],
  };
  for (const c of CASES.filter((c) => !o.only || o.only.includes(c.id))) {
    process.stderr.write(`${c.id}: `);
    const t = Date.now();
    const result = runCase(c, o, env);
    process.stderr.write(`${result.status}${result.reason ? ` (${result.reason.split("\n")[0]})` : ""} in ${((Date.now() - t) / 1000).toFixed(0)}s\n`);
    doc.cases.push(result);
  }
  doc.machine.load_after = os.loadavg().map((x) => Number(x.toFixed(2)));
  const out = o.out ?? path.join(root, "benchmarks", "results", `${doc.generated.slice(0, 10)}-${process.platform}-${os.arch()}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
  process.stderr.write(`wrote ${path.relative(process.cwd(), out)}\n`);
}

function check(file) {
  const doc = JSON.parse(fs.readFileSync(file, "utf8"));
  const bad = doc.cases.flatMap(problems);
  for (const p of bad) console.error(p);
  console.log(`${doc.cases.filter((c) => c.status === "ok").length} cases checked, ${bad.length} problems`);
  return bad.length === 0;
}

function main() {
  const o = parse(process.argv.slice(2));
  if (o.cmd === "run") return run(o);
  const file = o.files[0];
  if (!file) throw new Error(`${o.cmd} needs a results file`);
  if (o.cmd === "check") return process.exit(check(file) ? 0 : 1);
  if (o.cmd === "render") {
    const block = render(JSON.parse(fs.readFileSync(file, "utf8")));
    if (o.into) fs.writeFileSync(o.into, intoMarkdown(fs.readFileSync(o.into, "utf8"), block));
    else console.log(block);
    return;
  }
  throw new Error(`unknown command ${o.cmd} (run, check, render)`);
}

try {
  main();
} catch (e) {
  console.error(`suite: ${e.message}`);
  process.exit(1);
}
