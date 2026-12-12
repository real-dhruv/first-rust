<p align="center"><img src="docs/assets/banner.svg" alt="first-rust: port the slow 5% of your app to Rust, prove it matches, measure what it is worth" width="100%"></p>

**Port the slowest 5% of your app to Rust. Prove it behaves identically. Know exactly how much that proof is worth.**

Most of an application's run time sits in a handful of functions. first-rust profiles your app, finds them, has your coding agent rewrite only those in Rust, replays real recorded calls against the port to check that every answer matches, and swaps it in. Switching back is one command (or one environment variable), so adopting it is never a one-way door.

<p align="center"><img src="docs/assets/pipeline.svg" alt="The five steps: profile, port, prove, switch, measure" width="100%"></p>

It works on 13 host languages from the same workflow: Python, JavaScript and TypeScript, Ruby, Java, Kotlin, Go, PHP, C, C++, CUDA host code, Swift, C#, R and PowerShell.

## The numbers

Whole-application speedup, original versus Rust port, measured by the suite in this repository: three full runs of 15 rounds per host on an Apple M5 (10 cores, 16 GB), median of the three, using the reference ports in `examples/`.

<p align="center"><img src="docs/assets/speedup.svg" alt="Bar chart of whole-app speedup by host language, median of three runs with the range" width="100%"></p>

| Host | Speedup (median of 3 runs) | Range across runs |
|---|---:|---:|
| Python | **114x** | 104-123x |
| Ruby | **41.6x** | 41.2-42.1x |
| TypeScript (Node) | **29.3x** | 29.0-29.6x |
| C# | **15.3x** | 12.9-15.9x |
| C++ | **13.0x** | 11.0-13.8x |
| C (Mandelbrot) | **9.89x** | 8.79-10.5x |
| PowerShell | **3.97x** | 3.88-4.05x |

Every figure traces to a committed run in [`benchmarks/results/`](benchmarks/results), and `node benchmarks/suite.mjs check` recomputes each one from the raw samples. Run-to-run spread is 2-4% for Ruby, TypeScript and PowerShell and 18-25% for Python, C#, C and C++, so treat those four as rough. Ports use every core, so results scale with your machine. Hardware, methodology and variance: [BENCHMARKS.md](BENCHMARKS.md).

## Why you can trust a port

A speedup is worthless if the port is wrong. Every port is checked three ways before it can be switched on:

- **Replay.** Up to 500 real calls recorded from your own app, plus edge cases (NaN, infinities, negative zero, empty and non-ASCII input, larger inputs) answered by the original.
- **Hold-out.** Every fifth recorded call is hidden from the agent, so a port cannot special-case what it was shown.
- **Gate.** Nothing is enabled until every case matches, and a port that is slower per call stays off.

<p align="center"><img src="docs/assets/demo.svg" alt="Terminal replay of a real verify --coverage run on the Python demo" width="100%"></p>

This version adds the part most verifiers leave out: **how much a pass actually covers.** `33/33 pass` can mean one real call and 32 derived ones. Now `verify` reports how many inputs were distinct and what shape the arguments had, and `verify --coverage` rebuilds the port with LLVM counters, replays against it and lists the lines that never ran. On the bundled Python demo that finds a real untested branch. `check --min-coverage 90` turns it into a CI gate. Details: [docs/COVERAGE.md](docs/COVERAGE.md).

## What I changed

I took an existing, well-designed tool and re-engineered the verifier and the measurement around it. Each change is its own commit, so `git log` is the diff.

**Verification you can quantify**
- [`cfc6cfb`](https://github.com/real-dhruv/first-rust/commit/cfc6cfb): input statistics per replay (recorded, distinct, distinct results, argument shapes) in `src/coverage.rs`.
- [`9a8037a`](https://github.com/real-dhruv/first-rust/commit/9a8037a): line coverage of the port during replay, on all seven hosts I could run.
- [`1eac349`](https://github.com/real-dhruv/first-rust/commit/1eac349): `check --min-coverage PCT`, verdict `insufficient_coverage`.
- [`373a200`](https://github.com/real-dhruv/first-rust/commit/373a200): C, C++ and C# produced no coverage because the replay's timing phase outran the 120 s limit and the killed process never wrote its profile. Found by running every host.

**Measurement you can audit**
- [`02eb9c6`](https://github.com/real-dhruv/first-rust/commit/02eb9c6): a seeded 95% bootstrap confidence interval on the median speedup, with tests.
- [`8159ff2`](https://github.com/real-dhruv/first-rust/commit/8159ff2): runs the real pipeline on every host and records machine, commit and every sample. `check` recomputes every number from the samples; `spread.mjs` compares whole runs, because I found that one run's interval understated the real variation.

**Bugs found by running everything, with regression tests**
- [`94d1330`](https://github.com/real-dhruv/first-rust/commit/94d1330) and [`a1d1743`](https://github.com/real-dhruv/first-rust/commit/a1d1743): a project reached through a symlink (macOS `/var` is `/private/var`) made Node and Ruby scans find nothing and broke Python's verify. One shared fix for every backend.

**Reproducible builds.** [`c009c92`](https://github.com/real-dhruv/first-rust/commit/c009c92) pins the toolchain; [`85e756a`](https://github.com/real-dhruv/first-rust/commit/85e756a) makes CI and release use it and runs coverage on the demo.

**Scope, stated plainly.** The ports in my benchmarks are the repository's reference ports, not agent-written ones, on one machine on battery power. Java, PHP, Go and R were not installed, so they have no numbers. I did not add a new port-target language: the core builds around a Cargo crate, which makes that a refactor rather than a feature.

## Adopted from EL4CTEO/fast-anything, Apache-2.0/MIT

first-rust is built on [fast-anything](https://github.com/EL4CTEO/fast-anything) by EL4CTEO (v1.8.2), whose profiler, record-and-replay design and 13 language backends are the foundation. It is licensed MIT OR Apache-2.0; both license files are byte-identical to upstream's. Files I changed substantially carry a modification notice, as Apache-2.0 section 4(b) requires, and [NOTICE](NOTICE) lists the attribution. The first commit, [`d1bf596`](https://github.com/real-dhruv/first-rust/commit/d1bf596), is the untouched upstream tree.

## Quick start

Build from source (the published upstream packages do not include the changes above):

```sh
cargo build --release
./target/release/fast-anything doctor        # checks your runtimes and Rust
./target/release/fast-anything go --agent claude -- python3 app.py
```

Use the command you normally run your app with (`node app.ts`, `go run .`, `dotnet run`, `pwsh app.ps1`). `--agent` takes `claude`, `codex`, or any command that reads a prompt on stdin. Scanning needs only your app's runtime; porting needs [Rust](https://rustup.rs).

Step by step:

| Command | What it does |
|---|---|
| `scan [--] <cmd>` | Profiles the app and ranks functions by time and portability |
| `port [id]` | Records real calls and creates a one-function Rust crate with a `TASK.md` for the agent |
| `verify [--coverage]` | Builds the port and replays every recorded call against it |
| `coverage [id]` | Shows which lines of the port the replay never ran |
| `enable` / `disable` | Switches the Rust in or out |
| `bench` | Times the whole app, original versus Rust, with an A/A noise control and a 95% interval |
| `check [--min-coverage PCT]` | Replays enabled ports and checks correctness and performance, for CI |
| `report` | Markdown and SVG summary for a pull request |
| `status`, `doctor`, `languages` | Where things stand, what is installed, what is supported |

`FAST_ANYTHING_DISABLE=1` runs the original code at any time. Most commands take `--json`.

### In CI

```sh
fast-anything check --runs 5 --max-slowdown 3 --min-coverage 90
```

It rebuilds and replays each enabled port, then benchmarks the application. A stale recording, failed replay, output mismatch, slowdown beyond both the noise band and your budget, or coverage below the gate fails the command. Timing inside the noise band is reported as inconclusive and does not fail on its own.

## Languages

| Language | How it is run |
|---|---|
| Python 3.10+ | `python3 app.py` (PyO3) |
| JavaScript / TypeScript | `node` 22+, `bun`, `deno run -A` (napi-rs) |
| Ruby 3.3+ | `ruby app.rb` |
| Java 22+ | `java App.java`, Maven, Gradle |
| Kotlin/JVM | Gradle, JDK 22+ |
| Go 1.22+ | `go run .` |
| PHP 8.1+ | `php app.php` (FFI extension) |
| C / C++ | gcc, clang, icx/icpx |
| CUDA host code | `nvcc -O2 -std=c++17 app.cu` |
| Swift 6+ | `swift run -c release`, or a macOS `xcodebuild` scheme |
| C# / .NET 8+ | `dotnet run -c Release` |
| R 4.0+ | `Rscript app.R` |
| PowerShell 7+ / 5.1 | `pwsh app.ps1`, `powershell -File app.ps1` |

Python and JavaScript/TypeScript use native bindings; every other host calls the port through one C entry point with no headers or extra tools. It ports top-level, deterministic functions that take plain data (numbers, strings, lists, maps). `scan` says why anything else cannot move yet. Roadmap and details: [docs/LANGUAGES.md](docs/LANGUAGES.md). Android apps are profiled on the device with `scan --android PACKAGE`; that mode ranks methods and does not port them.

## Agents

- **Claude Code:** the repository ships a plugin manifest in `.claude-plugin/`.
- **MCP server** (any client): `fast-anything mcp`.
- **Skill:** [`skills/fast-anything`](skills/fast-anything/SKILL.md) teaches an agent the loop.

## Development

```sh
cargo test                                  # one test needs Ruby 3.4+ on PATH
node --test benchmarks/suite.test.mjs
rustup component add llvm-tools             # for verify --coverage; rust-toolchain.toml lists it
node benchmarks/suite.mjs run --runs 15     # then: check FILE, render FILE --into BENCHMARKS.md
```

## License

Either [Apache License 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), at your option. See [NOTICE](NOTICE).
