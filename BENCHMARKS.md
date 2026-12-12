# Benchmarks

Every number in the README comes from the run below. The raw samples are in
[`benchmarks/results/2026-12-12-darwin-arm64.json`](benchmarks/results/2026-12-12-darwin-arm64.json), and
`node benchmarks/suite.mjs check FILE` recomputes every speedup and median from them.

## Hardware and conditions

| | |
|---|---|
| Machine | Apple M5, 10 logical cores, 16 GB |
| OS | macOS 26.5.2, arm64 |
| Power | **Battery.** The laptop could not be plugged in, so it may throttle. Rerun plugged in for a cleaner number. |
| Load | 1-minute load 2.2 before the run, 2.3 after (nothing else of mine ran) |
| Toolchain | rustc 1.100.1 (pinned in `rust-toolchain.toml`) |
| Tool | fast-anything 1.8.2 at commit `8159ff2` (run as `81fd217` before a commit-message rewrite; same tree) |

## Methodology

- **What is timed:** the whole app, run the way a user runs it (`python3 app.py`, `node app.mjs`, a compiled C binary and so on), once with the original function and once with the Rust port.
- **Which port:** upstream's `reference/` port for each example, copied in where an agent would have written one. These are not agent-written ports. The suite runs the real pipeline otherwise: `scan`, `port`, `verify --coverage`, `enable`, `bench`, `disable`.
- **Rounds:** 15 measured rounds per host. Each round runs the original, the original again (an A/A control), and the Rust port, with the order rotated between rounds. One uncounted warm-up run per side comes first.
- **Statistic:** the median of per-round ratios (original / Rust), with a 95% bootstrap confidence interval from 10,000 resamples with a fixed seed, so it is deterministic. The interval is on the median speedup, not on one run.
- **Variance:** the A/A noise column is how far the original differs from itself between its two slots. A speedup is called "faster" only if it clears that band. Python's spread is ±1.3%, PowerShell's ±3.1%, the highest here.
- **Correctness first:** a result only counts if `verify` passed and the original and the port printed the same output.
- **Integrity:** `suite.mjs check` fails if a recorded speedup or median doesn't match its raw samples, or if the CI doesn't contain the speedup.

## Results

<!-- results:begin -->

Measured 2026-12-12 on Apple M5 (10 logical cores, 16 GB), macOS 26.5.2, arm64. fast-anything 1.8.2 at `8159ff2`, rustc 1.100.1 (20ddd0171 2026-11-25). 15 measured rounds per host. Power: Battery Power.

### Whole app, original vs. Rust port

| Host | Original | With Rust | Speedup | 95% CI | A/A noise | Verdict |
|---|---:|---:|---:|---:|---:|---|
| Python | 3.85 s | 31 ms | **123×** | 121–123× | ±1.3% | faster |
| TypeScript (Node) | 3.08 s | 0.10 s | **29.6×** | 29.3–29.9× | ±1.3% | faster |
| Ruby | 2.51 s | 60 ms | **42.1×** | 41.6–42.8× | ±1.3% | faster |
| C# | 3.79 s | 0.24 s | **15.9×** | 15.8–16.3× | ±0.5% | faster |
| PowerShell | 2.29 s | 0.57 s | **4.05×** | 4.02–4.09× | ±3.1% | faster |
| C | 4.99 s | 0.47 s | **10.5×** | 10.3–10.7× | ±0.0% | faster |
| C++ | 5.42 s | 0.40 s | **13.8×** | 13.4–13.8× | ±2.3% | faster |

### What verify checked

| Host | Calls passed | Recorded (distinct) | Held out | Port lines that ran | Per call, Rust vs. host |
|---|---:|---:|---:|---:|---:|
| Python | 33/33 | 1 (1) | 0 | 62/63 (98.4%) | 1,110× |
| TypeScript (Node) | 35/35 | 1 (1) | 0 | 54/56 (96.4%) | 88.5× |
| Ruby | 37/37 | 1 (1) | 0 | 58/58 (100%) | 1,674× |
| C# | 40/40 | 1 (1) | 0 | 58/58 (100%) | 33.7× |
| PowerShell | 35/35 | 1 (1) | 0 | 61/62 (98.4%) | 8,515× |
| C | 53/53 | 8 (8) | 1 | 30/30 (100%) | 10.9× |
| C++ | 38/38 | 1 (1) | 0 | 63/63 (100%) | 17.2× |

### Not measured

- **Java**: skipped, `java --version` fails here, so java isn't installed
- **Go**: skipped, `go version` fails here, so go isn't installed
- **PHP**: skipped, `php --version` fails here, so php isn't installed
- **R**: skipped, `Rscript --version` fails here, so Rscript isn't installed

<!-- results:end -->

## Reproducing the README's 116× claim

Upstream's README reports 116× for the Python fuzzy-dedupe example (4.91 s to 42 ms, i5-10500, 12 threads). On this machine the same example measures **123×** (3.85 s to 31 ms, CI 121–123×), so the claim reproduces, and slightly exceeds it on hardware with a fast single core. The caveat from upstream's own note applies: ports use all cores, so whole-app speedups scale with thread count.

Upstream's other rows (PHP, Go, Java) were not reproduced: those runtimes aren't installed here.

## Cost of `verify --coverage`

The Python demo, 5 runs of each command, wall time including the rebuild:

| Command | Median | Runs |
|---|---:|---|
| `verify` | 12.4 s | 12.34, 12.53, 12.48, 12.36, 12.34 |
| `verify --coverage` | 29.6 s | 38.89, 29.63, 29.46, 29.59, 29.22 |

Coverage costs about 2.4× plain verify. It builds the port a second time with counters and rebuilds the normal one after. The first run (38.9 s) includes the cold build of the instrumented dependencies. That test was timed with `time` around the command, one machine, 5 samples, with no warm-up, so treat it as an order of magnitude.

## Limits

- One machine, on battery. The ratios are stable within a run (see the CIs), but I haven't shown them across machines.
- Reference ports, not agent-written ones.
- The recorded inputs for most hosts are one call, so "33/33" is mostly derived cases. `docs/COVERAGE.md` shows what that means for the lines-ran figure.

## Rerun

```sh
. ~/.cargo/env
node benchmarks/suite.mjs run --runs 15
node benchmarks/suite.mjs check benchmarks/results/<file>.json
node benchmarks/suite.mjs render benchmarks/results/<file>.json --into BENCHMARKS.md
```
