// Added by Dhruv Pawar (2026) to EL4CTEO/fast-anything; see NOTICE. MIT OR Apache-2.0.

//! What a verify run exercised, as numbers instead of a bare "N/N passed": the shape of the
//! inputs it replayed, so a pass over one tiny recorded call can't pass for more than it is.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Coverage {
    pub inputs: Inputs,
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
        let c = Coverage { inputs: inputs([case("[1]", "1").as_str()]) };
        let back: Coverage = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(back, c);
        assert_eq!(serde_json::from_str::<Coverage>("{}").unwrap(), Coverage::default());
    }
}
