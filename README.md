# first-rust

**Don't rewrite it in Rust. Rewrite the 5% that's slow.** This is a Rust CLI that finds the hot functions in an app (14 host languages), has a coding agent port only those to Rust, replays recorded calls to prove the port returns the same results, and swaps it in. It's reversible, one function at a time.

## What I changed

I did not write this tool. I adopted [EL4CTEO/fast-anything](https://github.com/EL4CTEO/fast-anything) v1.8.2 and reworked three areas: the verifier, the benchmarks and the CLI. Each change is its own commit, so `git log` is the diff.

**Verify now says how much a pass is worth.** Upstream printed `33/33 pass`; those 33 can be one real call plus 32 derived ones.
- [`cfc6cfb`](https://github.com/real-dhruv/first-rust/commit/cfc6cfb): reports what the replayed inputs were: how many were recorded, how many distinct, how many distinct results, and the shape of each argument (`src/coverage.rs`).
- [`9a8037a`](https://github.com/real-dhruv/first-rust/commit/9a8037a): `verify --coverage` and `coverage` rebuild the port with LLVM counters, replay against it, and report which lines ran and which never did. See [docs/COVERAGE.md](docs/COVERAGE.md). On the Python demo it finds one line no call reaches (the `max_distance < 0` early return).
- [`1eac349`](https://github.com/real-dhruv/first-rust/commit/1eac349): `check --min-coverage PCT` fails CI with verdict `insufficient_coverage`.
- [`373a200`](https://github.com/real-dhruv/first-rust/commit/373a200): a fix found by running all hosts: C, C++ and C# produced no coverage, because the replay's timing phase outlasted the time limit and the killed process never wrote its profile.

**Benchmarks are statistics, not a single ratio.**
- [`02eb9c6`](https://github.com/real-dhruv/first-rust/commit/02eb9c6): a seeded 95% bootstrap confidence interval on the median speedup (`src/bench.rs`, 6 tests).
- [`8159ff2`](https://github.com/real-dhruv/first-rust/commit/8159ff2): `benchmarks/suite.mjs` runs the whole pipeline on every host and writes JSON with the machine, commit and every sample. `check` recomputes each number from the raw samples. Methodology and results: [BENCHMARKS.md](BENCHMARKS.md).

**Two upstream bugs, fixed with regression tests.** A project reached through a symlink (macOS `/var` is `/private/var`) made Node and Ruby scans find nothing and Python's verify fail to import its module.
- [`94d1330`](https://github.com/real-dhruv/first-rust/commit/94d1330): Python runner.
- [`a1d1743`](https://github.com/real-dhruv/first-rust/commit/a1d1743): resolves the root once for every backend.

**Build and CI.** [`c009c92`](https://github.com/real-dhruv/first-rust/commit/c009c92) pins the toolchain (1.100.1, with `llvm-tools`). [`85e756a`](https://github.com/real-dhruv/first-rust/commit/85e756a) makes CI and release use that pin, and runs `verify --coverage` on the demo.

**What I did not do.** I planned a new port-target language (Zig or Go) and dropped it: the core assumes a Cargo crate in build, scaffold, snapshot and the agent prompts, so it isn't a small change. The ports in my benchmarks are upstream's `reference/` ports, not agent-written ones. Java, PHP, Go and R aren't installed on my machine, so they have no numbers here.

## Adopted from EL4CTEO/fast-anything, Apache-2.0/MIT

All credit for the design and the 14 host backends goes to [EL4CTEO](https://github.com/EL4CTEO). It's licensed MIT OR Apache-2.0, and both license files here are byte-identical to upstream's. Files I changed substantially carry a modification notice at the top, as Apache-2.0 §4(b) requires. See [NOTICE](NOTICE). The first commit, [`d1bf596`](https://github.com/real-dhruv/first-rust/commit/d1bf596), is the untouched upstream tree at `b72f9e1`.

## Results

Measured by `benchmarks/suite.mjs`: three full runs of 15 rounds per host on an Apple M5 (10 cores, 16 GB) on battery power, with upstream's reference ports. The speedup is the median of the three runs. Per-run tables, methodology and variance are in [BENCHMARKS.md](BENCHMARKS.md); raw samples are in [`benchmarks/results/`](benchmarks/results).

| Host | Speedup (median of 3 runs) | Range across runs |
|---|---:|---:|
| Python | **114×** | 104–123× |
| TypeScript (Node) | **29.3×** | 29.0–29.6× |
| Ruby | **41.6×** | 41.2–42.1× |
| C# | **15.3×** | 12.9–15.9× |
| C++ | **13.0×** | 11.0–13.8× |
| C (Mandelbrot) | **9.89×** | 8.79–10.5× |
| PowerShell | **3.97×** | 3.88–4.05× |

Upstream's README claims 116× for Python on its own hardware. Here it is 114× (median), within about 10%. Run-to-run spread is 2–4% for TypeScript, Ruby and PowerShell and 18–25% for Python, C#, C and C++, so read those four as rough. Whole-app speedups depend on thread count, because the ports use every core.

## Install

**This fork's changes (coverage, CI interval) aren't in the published packages.** Build from source: `cargo build --release`, and run `target/release/fast-anything`. The commands below name the upstream packages, which are EL4CTEO's unmodified releases.

> [!IMPORTANT]
> The official site is [fastanything.com](https://fastanything.com/). `fast-anything[.]com` (with a hyphen) is not affiliated with this project. Do not download or run files from that site.

```sh
npm i -g @el4cteo/fast-anything      # or: cargo install fast-anything
```

The command is `fast-anything`. Scanning needs only your app's runtime; porting needs Rust ([rustup](https://rustup.rs)). `fast-anything doctor` checks both.

## Use

```sh
fast-anything go --agent claude -- python app.py
```

Use the command you normally run your app with (`node app.ts`, `go run .`, `gradle run`, `dotnet run`, `pwsh app.ps1`, …). `--agent` takes `claude`, `codex` or any command that reads a prompt on stdin.

Step by step:

| command | what it does |
|---|---|
| `scan [--] <cmd>` | profiles the app and ranks functions by time and portability |
| `port [id]` | records real calls and creates a one-function Rust crate with a `TASK.md` |
| `verify` | builds the port and replays every recorded call against it |
| `enable` / `disable` | switches the Rust in or out |
| `check` | replays enabled ports and checks whole-app correctness and performance for CI |
| `bench` | times the whole app, original vs Rust, with an A/A noise control |
| `report` | markdown + SVG card for your PR |
| `status` / `doctor` | where things stand / what's installed |
| `languages` | what it speaks, what's installed here, and the roadmap |

Useful `scan` flags: `--duration 30` for servers and GUIs, `--calibrate` to measure the profiler's overhead, `--explain` to check the setup without running, `--keep-failed` (Python) to rank a run that exits non-zero, with a warning, instead of aborting. The table shows each function's total and self time; a function whose own code (plus the helpers a port would cover) is under 2% of the run is marked "time is in callees/I/O", because a port can't speed up database, network or library calls. Commands with `--json`: scan, port, verify, enable, disable, bench, check, import, report, status, doctor, languages.

### Check a port in CI

After enabling a port, run `fast-anything check --runs 5 --max-slowdown 3`. It rebuilds and replays each enabled port before benchmarking the application. An outdated recorded source, failed replay, stable output mismatch, or slowdown above both the A/A noise band and the percentage budget fails the command. A failed replay switches that port back to the original, as with `verify`. Timing inside the noise band or variable original output produces an inconclusive verdict. Inconclusive exits successfully unless another check fails.

Use `--json` for the verdict, replay details and wall-time samples in seconds (original, original control, enabled). The default output is a Markdown summary for your PR.

## Proof, not vibes

<p align="center"><img src="https://raw.githubusercontent.com/EL4CTEO/fast-anything/main/docs/assets/verify.gif" alt="verify catches a wrong port" width="820"></p>

- Every port is replayed against up to 500 real calls, plus edge cases (NaN, ±infinity, -0.0, empty, non-ASCII, bigger inputs) answered by the original.
- Every 5th call is held out from the agent, so a port can't special-case what it was shown.
- Nothing is enabled until all cases match, and a port that's slower per call stays off.
- `FAST_ANYTHING_DISABLE=1` runs the original any time.

## Languages

| language | how it's run |
|---|---|
| Python 3.10+ | `python app.py` (PyO3) |
| JavaScript / TypeScript | `node` 22+, `bun`, `deno run -A` (napi-rs) |
| Ruby 3.3+ | `ruby app.rb` |
| Java 22+ | `java App.java`, Maven, Gradle |
| Kotlin/JVM | Gradle, `src/main/kotlin`, JDK 22+ |
| Go 1.22+ | `go run .` |
| PHP 8.1+ | `php app.php` (FFI extension) |
| C / C++ | gcc, clang, icx/icpx |
| CUDA host code | `nvcc -O2 -std=c++17 app.cu` |
| Swift 6+ | `swift run -c release PRODUCT`, or a macOS `xcodebuild` scheme |
| C# / .NET 8+ | `dotnet run -c Release` |
| R 4.0+ | `Rscript app.R` |
| PowerShell 7+ / Windows PowerShell 5.1 | `pwsh app.ps1`, `powershell -File app.ps1` |

Python and JS/TS use native bindings; the rest call the port through one C entry point, with no headers or extra tools. It ports top-level, deterministic functions that take plain data (numbers, strings, lists, maps, arrays). `scan` says why anything else can't move yet. What's next, and why some languages aren't coming: [docs/LANGUAGES.md](docs/LANGUAGES.md).

### Swift and CUDA

```sh
fast-anything scan -- swift run -c release SwiftHost
fast-anything scan -- xcodebuild -project SwiftHost.xcodeproj -scheme SwiftHost
fast-anything scan -- nvcc -O2 -std=c++17 -arch=sm_86 app.cu
```

Run SwiftPM from the package root. Swift ports take plain values and target deterministic free functions and static methods. For macOS GUI benchmarks, use a repeatable workload that exits after exercising the target function.

CUDA uses the original nvcc build and GPU kernels. Fast Anything profiles the host and ports deterministic host functions. The experimental `cuda-device` command links explicit Rust device code into a CUDA kernel wrapper, and `cuda-trace` records GPU activity with Nsight Systems. [Swift example](examples/swift-host) · [CUDA example](examples/cuda-host) · [Toolchain and profiling details](docs/LANGUAGES.md#swift-and-cuda)

## Android

Android apps run on ART, so they're profiled on the device instead:

```sh
fast-anything scan --android com.example.app --duration 10
```

It ranks the app's own methods with simpleperf over adb (debuggable or profileable build). Device measurements (`import gfxinfo`, `perfetto`, `simpleperf`, `json`) go in the report in their own section. Ranking only: Android code isn't ported, and ART times are never compared with host ones.

## Agents

- **Claude Code**: `/plugin marketplace add EL4CTEO/fast-anything`, then `/plugin install fast-anything@fast-anything`
- **Codex**: `codex plugin marketplace add EL4CTEO/fast-anything`
- **MCP server** (any client): `claude mcp add fast-anything -- fast-anything mcp`
- **Skill**: [`skills/fast-anything`](skills/fast-anything/SKILL.md) teaches any agent the loop

## License

Licensed under either of [Apache License 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), at your option. See [NOTICE](NOTICE) for attribution.

## Development

```sh
cargo test            # the Ruby test needs Ruby >= 3.4 on PATH
node --test benchmarks/suite.test.mjs
rustup component add llvm-tools   # for verify --coverage (rust-toolchain.toml lists it)
node benchmarks/suite.mjs run --runs 15   # then: render FILE --into BENCHMARKS.md
```
