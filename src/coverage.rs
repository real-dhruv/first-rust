// Added by Dhruv Pawar (2026) to EL4CTEO/fast-anything; see NOTICE. MIT OR Apache-2.0.

//! What a verify run exercised, as numbers instead of a bare "N/N passed": the shape of the
//! inputs it replayed, and (with `verify --coverage`) which lines of the Rust port ran, so a pass
//! over one tiny recorded call can't pass for more than it is.

use crate::backend::{self, BuildKind};
use crate::state::{Ctx, Port};
use crate::{ui, util};
use anyhow::{Context, Result, anyhow, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Coverage {
    pub inputs: Inputs,
    /// Set by `verify --coverage`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lines: Option<Lines>,
    /// Why `lines` is missing when it was asked for.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unavailable: Option<String>,
}

/// Which lines of the port's Rust source ran while verify replayed its calls.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Lines {
    /// The measured file, relative to the crate: src/port.rs for a C-bridge host (src/lib.rs there is
    /// generated glue), src/lib.rs where the port is the whole crate.
    pub file: String,
    /// Lines the compiler emitted code for that ran at least once.
    pub covered: usize,
    /// Lines the compiler emitted code for.
    pub total: usize,
    /// covered / total, in %, to one decimal.
    pub percent: f64,
    /// Line numbers that never ran, ascending.
    pub uncovered: Vec<u32>,
}

/// The replayed calls, by what they feed the port.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Inputs {
    /// Calls stored for the port: recorded and held out, plus any derived cases the host saved when it
    /// recorded. Python, Node and Ruby derive theirs while verify runs, so those are only counted in verify.
    pub stored: usize,
    /// Calls recorded from the real app (not derived).
    pub recorded: usize,
    /// Of the recorded calls, how many have an argument list that no earlier recorded call has.
    pub distinct: usize,
    /// Distinct results among the cases that return one. A port that answers every call alike shows 1.
    pub distinct_results: usize,
    /// Cases whose expected outcome is an error.
    pub errors: usize,
    /// What each argument position was fed, over the stored calls.
    pub args: Vec<ArgShape>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct ArgShape {
    /// Zero-based position in the call.
    pub position: usize,
    /// JSON kinds seen, sorted: array, bool, float, int, null, object, string.
    pub kinds: Vec<String>,
    /// Smallest and largest string (in characters), array or object (in items) seen; None when only scalars were.
    pub min_len: Option<usize>,
    pub max_len: Option<usize>,
    /// Some string anywhere in the argument had a non-ASCII character.
    pub non_ascii: bool,
}

impl Inputs {
    /// Recorded calls that repeat an earlier one: they add replays, not coverage.
    pub fn duplicates(&self) -> usize {
        self.recorded - self.distinct
    }
}

#[derive(Default)]
struct Shape {
    kinds: BTreeSet<&'static str>,
    min_len: Option<usize>,
    max_len: Option<usize>,
    non_ascii: bool,
}

impl Shape {
    fn see(&mut self, v: &Value) {
        self.kinds.insert(kind(v));
        let len = match v {
            Value::String(s) => Some(s.chars().count()),
            Value::Array(a) => Some(a.len()),
            Value::Object(o) => Some(o.len()),
            _ => None,
        };
        if let Some(n) = len {
            self.min_len = Some(self.min_len.map_or(n, |m| m.min(n)));
            self.max_len = Some(self.max_len.map_or(n, |m| m.max(n)));
        }
        self.non_ascii |= has_non_ascii(v);
    }
}

fn kind(v: &Value) -> &'static str {
    match v {
        Value::Null => "null",
        Value::Bool(_) => "bool",
        Value::Number(n) if n.is_f64() => "float",
        Value::Number(_) => "int",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

fn has_non_ascii(v: &Value) -> bool {
    match v {
        Value::String(s) => !s.is_ascii(),
        Value::Array(a) => a.iter().any(has_non_ascii),
        Value::Object(o) => o.iter().any(|(k, v)| !k.is_ascii() || has_non_ascii(v)),
        _ => false,
    }
}

/// The inputs behind a replay, from the JSON lines of the cases it ran (recordings.jsonl format).
/// Lines that aren't JSON are skipped, as the replay skips them.
pub fn inputs<'a>(lines: impl IntoIterator<Item = &'a str>) -> Inputs {
    let mut out = Inputs::default();
    let (mut seen, mut results) = (BTreeSet::new(), BTreeSet::new());
    let mut shapes: Vec<Shape> = Vec::new();
    for line in lines {
        let Ok(case) = serde_json::from_str::<Value>(line) else { continue };
        out.stored += 1;
        if case.get("derived").is_none() {
            out.recorded += 1;
            out.distinct += usize::from(seen.insert(case["args"].to_string()));
        }
        if case.get("raises").is_some() {
            out.errors += 1;
        } else {
            results.insert(case["result"].to_string());
        }
        for (i, arg) in case["args"].as_array().into_iter().flatten().enumerate() {
            if shapes.len() <= i {
                shapes.resize_with(i + 1, Shape::default);
            }
            shapes[i].see(arg);
        }
    }
    out.distinct_results = results.len();
    out.args = shapes
        .into_iter()
        .enumerate()
        .map(|(position, s)| ArgShape {
            position,
            kinds: s.kinds.into_iter().map(String::from).collect(),
            min_len: s.min_len,
            max_len: s.max_len,
            non_ascii: s.non_ascii,
        })
        .collect();
    out
}

impl ArgShape {
    /// "array, 3 to 700 items, non-ASCII"
    pub fn describe(&self) -> String {
        let mut parts = vec![self.kinds.join("/")];
        if let (Some(lo), Some(hi)) = (self.min_len, self.max_len) {
            let unit =
                if self.kinds.iter().any(|k| k == "string") && self.kinds.len() == 1 { "chars" } else { "items" };
            parts.push(if lo == hi { format!("{lo} {unit}") } else { format!("{lo} to {hi} {unit}") });
        }
        if self.non_ascii {
            parts.push("non-ASCII".into());
        }
        parts.join(", ")
    }
}

// ------------------------------------------------------------------ line coverage

/// Lines of the port's source that ran, from an lcov report: `file` is the one to read the lines of,
/// `shown` the name to give it. None if the report has no lines for it. Counts the DA records: the
/// LF/LH summary lines of llvm-cov's lcov disagree with them (72/71 against 63/62 on the Python demo).
pub fn parse_lcov(text: &str, file: &Path, shown: &str) -> Option<Lines> {
    let canonical = |p: &Path| fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let want = canonical(file);
    let mut hits: BTreeMap<u32, u64> = BTreeMap::new();
    let mut inside = false;
    for line in text.lines() {
        if let Some(path) = line.strip_prefix("SF:") {
            let path = Path::new(path);
            inside = path.file_name() == file.file_name() && (path == file || canonical(path) == want);
        } else if inside && let Some(da) = line.strip_prefix("DA:") {
            let mut parts = da.split(',');
            let (Some(n), Some(count)) = (parts.next(), parts.next()) else { continue };
            let (Ok(n), Ok(count)) = (n.parse::<u32>(), count.parse::<u64>()) else { continue };
            let hit = hits.entry(n).or_default();
            *hit = (*hit).max(count);
        }
    }
    if hits.is_empty() {
        return None;
    }
    let covered = hits.values().filter(|c| **c > 0).count();
    let total = hits.len();
    Some(Lines {
        file: shown.to_string(),
        covered,
        total,
        percent: (covered as f64 * 1000.0 / total as f64).round() / 10.0,
        uncovered: hits.iter().filter(|(_, c)| **c == 0).map(|(n, _)| *n).collect(),
    })
}

/// "41, 58-60": ascending line numbers, with runs joined.
pub fn ranges(lines: &[u32]) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let (start, mut end) = (lines[i], lines[i]);
        while i + 1 < lines.len() && lines[i + 1] == end + 1 {
            i += 1;
            end = lines[i];
        }
        out.push(if start == end { start.to_string() } else { format!("{start}-{end}") });
        i += 1;
    }
    out.join(", ")
}

/// An LLVM tool from the toolchain that builds the crate in `dir` (the rustup component llvm-tools).
fn llvm_tool(dir: &Path, name: &str) -> Result<PathBuf> {
    let rustc = |args: &[&str]| -> Result<String> {
        let out = util::output(
            Command::new("rustc").args(args).current_dir(dir),
            "rustc (install Rust from https://rustup.rs)",
        )?;
        ensure!(out.status.success(), "rustc {} failed", args.join(" "));
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    };
    let sysroot = rustc(&["--print", "sysroot"])?;
    let version = rustc(&["-vV"])?;
    let host = version.lines().find_map(|l| l.strip_prefix("host: ")).context("rustc -vV names no host")?;
    let path = Path::new(sysroot.trim())
        .join("lib")
        .join("rustlib")
        .join(host)
        .join("bin")
        .join(format!("{name}{}", std::env::consts::EXE_SUFFIX));
    ensure!(path.is_file(), "{name} isn't installed: add it with  rustup component add llvm-tools");
    Ok(path)
}

/// The installed llvm-cov's first version line, for doctor.
pub fn llvm_cov_version() -> Option<String> {
    let tool = llvm_tool(Path::new("."), "llvm-cov").ok()?;
    let out = Command::new(tool).arg("--version").output().ok()?;
    String::from_utf8_lossy(&out.stdout).lines().find(|l| l.contains("version")).map(|l| l.trim().to_string())
}

/// Sets LLVM_PROFILE_FILE for the replay's child processes and removes it again.
struct ProfileEnv;

impl ProfileEnv {
    fn set(pattern: &Path) -> ProfileEnv {
        // SAFETY: fast-anything runs one command at a time and no other thread touches the environment
        // here: the replay's helper threads only read pipes and start after this returns.
        unsafe { std::env::set_var("LLVM_PROFILE_FILE", pattern) };
        ProfileEnv
    }
}

impl Drop for ProfileEnv {
    fn drop(&mut self) {
        // SAFETY: as in set.
        unsafe { std::env::remove_var("LLVM_PROFILE_FILE") };
    }
}

/// Which lines of the port ran when verify replayed its calls. Builds the port with LLVM coverage
/// counters, replays against it (the host loads that build, so the counters fill as the calls run),
/// then rebuilds the normal port so the app keeps running what verify checked.
pub fn measure(ctx: &Ctx, port: &Port) -> Result<Lines> {
    ensure!(!cfg!(windows), "--coverage isn't supported on Windows yet");
    let dir = ctx.crate_dir(port);
    let profdata = llvm_tool(&dir, "llvm-profdata")?;
    let cov = llvm_tool(&dir, "llvm-cov")?;
    ui::step(format!("replaying again against a build of {} with coverage counters", ui::bold(&port.ext)));
    let work = ctx.fast.join("coverage").join(dir.file_name().unwrap_or_default());
    let _ = fs::remove_dir_all(&work);
    fs::create_dir_all(&work)?;
    let object = replay_instrumented(ctx, port, &work);
    remove_build_profiles(&dir);
    // the app must run the normal build again, whatever the replay did
    let restored = backend::build(ctx, port);
    let object = object?;
    restored?.map_err(|log| anyhow!("rebuilding the port after the coverage replay failed:\n{log}"))?;

    let profiles: Vec<PathBuf> = fs::read_dir(&work)?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "profraw"))
        .collect();
    ensure!(!profiles.is_empty(), "the replay wrote no coverage data: did its host process exit normally?");
    let merged = work.join("merged.profdata");
    let run = util::output(
        Command::new(&profdata).args(["merge", "-sparse"]).args(&profiles).arg("-o").arg(&merged),
        "llvm-profdata",
    )?;
    ensure!(run.status.success(), "llvm-profdata failed: {}", util::tail(&util::combined(&run), 8));
    let report = util::output(
        Command::new(&cov)
            .args(["export", "--format=lcov"])
            .arg(format!("-instr-profile={}", merged.display()))
            .arg(&object),
        "llvm-cov",
    )?;
    ensure!(report.status.success(), "llvm-cov failed: {}", util::tail(&String::from_utf8_lossy(&report.stderr), 8));
    let _ = fs::remove_dir_all(&work);
    let file = port.lang.port_file();
    parse_lcov(&String::from_utf8_lossy(&report.stdout), &dir.join("src").join(file), &format!("src/{file}"))
        .with_context(|| format!("llvm-cov reported no lines for src/{file}"))
}

/// The build runs rustc's own proc-macros (serde_derive) with the counters on, and they leave a
/// default_*.profraw in the crate folder: they describe the macros, not the port.
fn remove_build_profiles(crate_dir: &Path) {
    let Ok(entries) = fs::read_dir(crate_dir) else { return };
    for e in entries.flatten() {
        let name = e.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("default_") && name.ends_with(".profraw") {
            let _ = fs::remove_file(e.path());
        }
    }
}

/// Builds the counting port, replays the stored calls against it with the profiles going to `work`, and
/// returns the built library llvm-cov reads the line map from.
fn replay_instrumented(ctx: &Ctx, port: &Port, work: &Path) -> Result<PathBuf> {
    if let Err(log) = backend::build_kind(ctx, port, BuildKind::Coverage)? {
        bail!("the build with coverage counters doesn't compile:\n{log}");
    }
    let _profiles = ProfileEnv::set(&work.join("%p-%m.profraw"));
    let visible = util::count_lines(&ctx.crate_dir(port).join("recordings.jsonl"));
    let mut v = port.lang.verify(ctx, port)?;
    backend::finish_replay(ctx, port, visible, &mut v)?;
    ensure!(v.ok(), "{} of {} calls failed in the build with coverage counters", v.failed, v.total);
    let (built, _) = port.lang.artifact(&port.ext);
    Ok(backend::target_dir(ctx, BuildKind::Coverage).join("release").join(built))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn case(args: &str, result: &str) -> String {
        format!(r#"{{"args": {args}, "kwargs": {{}}, "result": {result}}}"#)
    }

    #[test]
    fn repeated_recorded_calls_count_once_as_distinct() {
        let lines = [case("[1, 2]", "3"), case("[1, 2]", "3"), case("[2, 2]", "4")];
        let i = inputs(lines.iter().map(String::as_str));
        assert_eq!((i.stored, i.recorded, i.distinct, i.duplicates()), (3, 3, 2, 1));
        assert_eq!(i.distinct_results, 2);
    }

    #[test]
    fn derived_cases_are_replayed_but_not_recorded() {
        let derived = r#"{"args": [""], "result": 0, "derived": "edge"}"#;
        let lines = [case(r#"["abc"]"#, "3"), derived.to_string()];
        let i = inputs(lines.iter().map(String::as_str));
        assert_eq!((i.stored, i.recorded, i.distinct), (2, 1, 1));
        assert_eq!(i.args[0].min_len, Some(0), "the empty-string edge case counts as covered");
        assert_eq!(i.args[0].max_len, Some(3));
    }

    #[test]
    fn errors_are_counted_and_do_not_add_results() {
        let raising = r#"{"args": [0], "raises": "ZeroDivisionError"}"#;
        let lines = [case("[1]", "1"), raising.to_string()];
        let i = inputs(lines.iter().map(String::as_str));
        assert_eq!((i.errors, i.distinct_results), (1, 1));
    }

    #[test]
    fn a_port_that_answers_everything_alike_shows_one_result() {
        let lines = [case("[1]", "0"), case("[2]", "0"), case("[3]", "0")];
        assert_eq!(inputs(lines.iter().map(String::as_str)).distinct_results, 1);
    }

    #[test]
    fn shapes_track_kinds_sizes_and_non_ascii_anywhere_in_an_argument() {
        let lines = [
            case(r#"[["ab", "cd"], 1, null]"#, "0"),
            case(r#"[["josé"], 2.5, null]"#, "0"),
            case(r#"[[], 3, {"k": 1}]"#, "0"),
        ];
        let i = inputs(lines.iter().map(String::as_str));
        assert_eq!(i.args.len(), 3);
        assert_eq!(i.args[0].kinds, ["array"]);
        assert_eq!((i.args[0].min_len, i.args[0].max_len), (Some(0), Some(2)));
        assert!(i.args[0].non_ascii);
        assert_eq!(i.args[1].kinds, ["float", "int"]);
        assert_eq!((i.args[1].min_len, i.args[1].max_len), (None, None));
        assert!(!i.args[1].non_ascii);
        assert_eq!(i.args[2].kinds, ["null", "object"]);
    }

    #[test]
    fn lines_that_are_not_json_are_skipped() {
        let lines = ["not json".to_string(), case("[1]", "1")];
        assert_eq!(inputs(lines.iter().map(String::as_str)).stored, 1);
        assert_eq!(inputs([]), Inputs::default());
    }

    #[test]
    fn string_sizes_count_characters_not_bytes() {
        let lines = [case(r#"["ééé"]"#, "0")];
        let i = inputs(lines.iter().map(String::as_str));
        assert_eq!(i.args[0].max_len, Some(3));
        assert_eq!(i.args[0].describe(), "string, 3 chars, non-ASCII");
    }

    #[test]
    fn describe_reads_like_a_sentence_fragment() {
        let shape = ArgShape {
            position: 0,
            kinds: vec!["array".into()],
            min_len: Some(3),
            max_len: Some(700),
            non_ascii: true,
        };
        assert_eq!(shape.describe(), "array, 3 to 700 items, non-ASCII");
        let scalar = ArgShape { kinds: vec!["int".into()], ..ArgShape::default() };
        assert_eq!(scalar.describe(), "int");
    }

    #[test]
    fn coverage_round_trips_and_old_state_without_it_still_loads() {
        let c = Coverage {
            inputs: inputs([case("[1]", "1").as_str()]),
            lines: Some(Lines { file: "src/lib.rs".into(), covered: 1, total: 2, percent: 50.0, uncovered: vec![7] }),
            unavailable: None,
        };
        let back: Coverage = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(back, c);
        assert_eq!(serde_json::from_str::<Coverage>("{}").unwrap(), Coverage::default());
    }

    const LCOV: &str = "TN:\n\
SF:/dep/serde.rs\nDA:1,5\nDA:2,0\nLF:2\nLH:1\nend_of_record\n\
SF:/crate/src/port.rs\nDA:3,4\nDA:4,0\nDA:5,0\nDA:6,0\nDA:8,2\nDA:8,0\nLF:6\nLH:2\nend_of_record\n";

    #[test]
    fn lcov_lines_of_the_port_file_only() {
        let lines = parse_lcov(LCOV, Path::new("/crate/src/port.rs"), "src/port.rs").unwrap();
        assert_eq!((lines.covered, lines.total), (2, 5), "serde.rs is not the port");
        assert_eq!(lines.uncovered, [4, 5, 6]);
        assert_eq!(lines.percent, 40.0);
        assert_eq!(lines.file, "src/port.rs");
    }

    #[test]
    fn a_line_counted_twice_is_covered_if_any_count_ran() {
        let lines = parse_lcov(LCOV, Path::new("/crate/src/port.rs"), "p").unwrap();
        assert!(!lines.uncovered.contains(&8), "DA:8,2 and DA:8,0 are one line that ran");
    }

    #[test]
    fn lcov_without_the_file_gives_nothing() {
        assert_eq!(parse_lcov(LCOV, Path::new("/crate/src/lib.rs"), "src/lib.rs"), None);
        assert_eq!(parse_lcov("", Path::new("/x.rs"), "x.rs"), None);
        assert_eq!(
            parse_lcov("SF:/x.rs\nDA:bad,line\n", Path::new("/x.rs"), "x.rs"),
            None,
            "unreadable DA lines are skipped"
        );
    }

    #[test]
    fn percent_rounds_to_one_decimal() {
        let text = "SF:/a.rs\nDA:1,1\nDA:2,1\nDA:3,0\n";
        assert_eq!(parse_lcov(text, Path::new("/a.rs"), "a.rs").unwrap().percent, 66.7);
        let all = "SF:/a.rs\nDA:1,3\n";
        let full = parse_lcov(all, Path::new("/a.rs"), "a.rs").unwrap();
        assert_eq!((full.percent, full.uncovered.len()), (100.0, 0));
    }

    #[cfg(unix)]
    #[test]
    fn lcov_paths_match_through_symlinks() {
        let dir = std::env::temp_dir().join(format!("fa-cov-link-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("real/src")).unwrap();
        fs::write(dir.join("real/src/port.rs"), "fn f() {}\n").unwrap();
        std::os::unix::fs::symlink(dir.join("real"), dir.join("link")).unwrap();
        let text = format!("SF:{}\nDA:1,1\n", dir.join("link/src/port.rs").display());
        let found = parse_lcov(&text, &dir.join("real/src/port.rs"), "src/port.rs");
        assert_eq!(found.map(|l| l.covered), Some(1));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ranges_join_runs_of_lines() {
        assert_eq!(ranges(&[]), "");
        assert_eq!(ranges(&[4]), "4");
        assert_eq!(ranges(&[4, 5, 6, 9, 11, 12]), "4-6, 9, 11-12");
    }
}
