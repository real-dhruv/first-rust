<!-- Added by Dhruv Pawar (2026) to EL4CTEO/fast-anything; see NOTICE. MIT OR Apache-2.0. -->

# What verify covered

`fast-anything verify` replays recorded calls against the Rust port and says how many gave the same
result. "33/33" sounds complete, but those 33 can be one real call plus 32 cases derived from it. This
page explains the numbers that say how much a pass is worth, and the two ways to ask for them.

## Inputs (always)

Every verify now prints what the port was fed:

```
ok 33/33 calls give the same result (1 recorded + 7 edge cases + 25 derived)
  inputs: 1 distinct of 1 recorded; 1 distinct result
    arg 1: array, 700 items, non-ASCII
```

They are measured on the calls stored for the port: the recorded ones in the crate, plus the ones held out
of it (`.fast/holdout/`), plus any derived cases the host saved when it recorded.

| Field (`coverage.inputs` in `--json`) | Meaning |
|---|---|
| `recorded` | Calls recorded from the real app. |
| `distinct` | Of those, calls whose arguments no earlier recorded call had. `recorded - distinct` repeats add replays, not coverage. |
| `distinct_results` | Different results among the stored calls. A port that answers every call alike shows 1. |
| `errors` | Calls whose expected outcome is an error. |
| `stored` | Every call counted above. |
| `args[]` | Per argument position: the JSON kinds seen, the smallest and largest string/array/object, and whether any string held a non-ASCII character. |

**What this does not see.** Python, Node and Ruby derive their edge cases while verify runs and never save
them, so those cases appear only as counts in the `(… edge cases + … derived)` line. Go, C/C++, Java and C#
save theirs when they record, and `args[]` includes them.

## Lines (`--coverage`)

```
$ fast-anything verify --coverage
ok 33/33 calls give the same result (1 recorded + 7 edge cases + 25 derived)
  inputs: 1 distinct of 1 recorded; 1 distinct result
    arg 1: array, 700 items, non-ASCII
  lines: 62/63 of src/lib.rs ran (98.4%); never ran: 23

$ fast-anything coverage
fuzzy.find_duplicates
  …
  never ran:
       23 |         return Ok(Vec::new());
```

That uncovered line is the `max_distance < 0` early return: none of the recorded or derived calls ever
took it, so a port that got it wrong would still pass.

How it is measured:

1. The port is built a second time with LLVM coverage counters (`-C instrument-coverage`) into
   `.fast/target-cov`.
2. The stored calls are replayed against that build. The host loads it exactly as it loads the real one, and
   the counters are written out when the host process exits.
3. `llvm-profdata` and `llvm-cov export --format=lcov` turn the profiles into per-line counts.
4. The normal build is restored, so the app keeps running the build verify checked. Timing in `verify` and
   `bench` always comes from that normal build; the counters slow the instrumented one down.

The measured file is the one the agent writes: `src/port.rs` behind a C bridge (Ruby, Java, Go, PHP, C, C++,
C#, Swift, Kotlin, R, PowerShell), `src/lib.rs` for Python and Node. Generated glue is not counted.

Counted lines are the ones the compiler emitted code for. They come from llvm-cov's `DA` records; its
`LF`/`LH` summary lines disagree with those records (72/71 against 63/62 on the Python demo), so they are
not used.

### Requirements and limits

- The `llvm-tools` rustup component (`rustup component add llvm-tools`; `fast-anything doctor` checks for it).
  `rust-toolchain.toml` in this repository already lists it.
- If the tools are missing, verify still passes, and the result says why lines were not measured
  (`coverage.unavailable`).
- Not supported on Windows yet; the flag says so.
- Line coverage says which code ran, not whether the answers were checked against enough different data.
  Read it together with the inputs.
- Tested here on macOS (Apple silicon) with the Python, Ruby and the other hosts in `BENCHMARKS.md`. The CI
  job runs it on Linux and macOS.

## In CI

```
fast-anything check --min-coverage 90
```

runs `verify --coverage` for every enabled port and fails with verdict `insufficient_coverage` if any port's
line coverage is below 90%, before timing anything. A port whose coverage could not be measured never
passes the gate. The JSON result carries `min_coverage_pct` and a per-port `coverage_ok`.

The same switch exists over MCP: `fast_verify` takes `"coverage": true`.
