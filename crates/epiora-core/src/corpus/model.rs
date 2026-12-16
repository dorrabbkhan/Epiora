//! v1.2 model-corpus adapter. `fixtures/model/*.json` intentionally
//! use the compact owner-reviewed schema (`results` keyed by registry
//! path plus a per-path class map), while the older corpus machinery
//! walks `{value, class}` leaves under `expected`. This module is the
//! single conversion point so comparison, validation reporting and
//! explain parity all read the same bytes without editing fixtures.

use crate::model::{ModelSpec, Term};
use crate::EngineError;
use serde_json::{json, Map, Value};

fn corpus(reason: impl Into<String>) -> EngineError {
    EngineError::CorpusFormat {
        reason: reason.into(),
    }
}

/// Whether a fixture document uses the v1.2 model schema.
pub fn is_model_fixture(fixture: &Value) -> bool {
    fixture
        .get("spec")
        .and_then(|s| s.get("kind"))
        .and_then(Value::as_str)
        .is_some()
        && fixture.get("results").is_some_and(Value::is_object)
}

fn parse_term(text: &str) -> Term {
    let factors: Vec<&str> = text.split('*').collect();
    if factors.len() == 1 {
        Term::Var(text.to_string())
    } else {
        Term::Interaction(
            factors
                .into_iter()
                .map(|factor| Term::Var(factor.to_string()))
                .collect(),
        )
    }
}

/// The `ModelSpec` a model fixture declares.
pub fn model_spec(fixture: &Value) -> Result<ModelSpec, EngineError> {
    let spec = &fixture["spec"];
    let dependent = spec["dependent"]
        .as_str()
        .ok_or_else(|| corpus("model spec.dependent is not a string"))?;
    let terms = spec["terms"]
        .as_array()
        .ok_or_else(|| corpus("model spec.terms is not an array"))?
        .iter()
        .map(|t| {
            t.as_str()
                .map(parse_term)
                .ok_or_else(|| corpus("model term is not a string"))
        })
        .collect::<Result<Vec<_>, _>>()?;
    Ok(ModelSpec {
        dependent: dependent.to_string(),
        terms,
        weight: spec["weight"].as_str().map(str::to_string),
        intercept: spec["intercept"]
            .as_bool()
            .ok_or_else(|| corpus("model spec.intercept is not a boolean"))?,
        conf: spec["conf"]
            .as_f64()
            .ok_or_else(|| corpus("model spec.conf is not a number"))?,
    })
}

fn dataset_id(fixture: &Value) -> Result<String, EngineError> {
    fixture["data"]
        .as_str()
        .and_then(|p| {
            p.strip_prefix("fixtures/data/")
                .and_then(|s| s.strip_suffix(".dataset.json"))
        })
        .map(str::to_string)
        .ok_or_else(|| corpus("model data is not fixtures/data/<id>.dataset.json"))
}

fn insert_leaf(segs: &[String], leaf: Value, into: &mut Map<String, Value>) {
    if let Some((first, rest)) = segs.split_first() {
        if rest.is_empty() {
            into.insert(first.clone(), leaf);
        } else {
            let child = into
                .entry(first.clone())
                .or_insert_with(|| Value::Object(Map::new()));
            if !child.is_object() {
                *child = Value::Object(Map::new());
            }
            if let Some(map) = child.as_object_mut() {
                insert_leaf(rest, leaf, map);
            }
        }
    }
}

fn expected_segments(path: &str) -> Vec<String> {
    let rest = path.split_once('.').map(|(_, rest)| rest).unwrap_or(path);
    for family in [
        "or_ci_lower",
        "or_ci_upper",
        "ci_lower",
        "ci_upper",
        "coef",
        "se",
        "t",
        "z",
        "p",
        "or",
    ] {
        if let Some(term) = rest.strip_prefix(&format!("{family}.")) {
            return vec![family.to_string(), term.to_string()];
        }
    }
    rest.split('.').map(str::to_string).collect()
}

/// Converts a model fixture to the standard corpus document shape.
/// The conversion is structural only: every expected number, undefined
/// reason and tolerance class is copied unchanged from the fixture.
pub fn standard_fixture(fixture: &Value) -> Result<Value, EngineError> {
    let case = fixture["case"]
        .as_str()
        .ok_or_else(|| corpus("model fixture has no string case"))?;
    let kind = fixture["spec"]["kind"]
        .as_str()
        .ok_or_else(|| corpus("model spec.kind is not a string"))?;
    let spec = model_spec(fixture)?;
    let spec_json = serde_json::to_value(&spec)
        .map_err(|e| corpus(format!("model spec does not serialize: {e}")))?;
    let classes = fixture["class"]
        .as_object()
        .ok_or_else(|| corpus("model class is not an object"))?;
    let mut expected = Map::new();
    for (path, value) in fixture["results"]
        .as_object()
        .ok_or_else(|| corpus("model results is not an object"))?
    {
        let class = classes
            .get(path)
            .and_then(Value::as_str)
            .ok_or_else(|| corpus(format!("{path}: no tolerance class")))?;
        let leaf_value = match value {
            Value::Number(_) => value.clone(),
            Value::Object(m) if m.contains_key("undefined") => Value::Null,
            _ => return Err(corpus(format!("{path}: bad result leaf"))),
        };
        let leaf = json!({
            "value": leaf_value,
            "class": class,
        });
        insert_leaf(&expected_segments(path), leaf, &mut expected);
    }
    Ok(json!({
        "id": case,
        "procedure": kind,
        "inputs": {
            "dataset": dataset_id(fixture)?,
            "spec": spec_json,
        },
        "expected": Value::Object(expected),
        "tolerance_classes": {
            "closed_form": crate::validation::ToleranceClass::ClosedForm.tolerance(),
            "iterative": crate::validation::ToleranceClass::Iterative.tolerance(),
        },
        "source": {
            "r_version": fixture["r"]["version"].as_str().unwrap_or(""),
            "packages": {},
        },
    }))
}

/// `standard_fixture` for model documents; other corpus documents are
/// cloned unchanged.
pub fn standard_or_clone(fixture: &Value) -> Result<Value, EngineError> {
    if is_model_fixture(fixture) {
        standard_fixture(fixture)
    } else {
        Ok(fixture.clone())
    }
}
