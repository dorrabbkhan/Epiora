//! REGRESS/LOGISTIC design-matrix construction (v1.2 Task 4):
//! type-driven continuous/categorical expansion, owner-approved
//! reference ordering, interactions, listwise deletion, weights and
//! pivot-tolerance aliasing detection. `(x)` in a `Term::Var` spelling
//! forces categorical expansion; unparenthesized Text and Boolean terms
//! are categorical and numeric/temporal terms continuous
//! (docs/methods/regression.md).

use super::coding::{cell, cell_cmp, split_var, term_vars, Cell};
use super::qr;
use crate::dataset::{ColumnData, Dataset};
use crate::EngineError;
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

/// One model term. Categorical variables expand to one `Level` dummy
/// per non-reference level; interactions are Cartesian products in
/// command order.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub enum Term {
    /// A variable, with the grammar's `(x)` spelling forcing
    /// categorical treatment.
    Var(String),
    /// One explicit dummy level of a categorical variable.
    Level { var: String, level: String },
    /// An interaction composed left-to-right.
    Interaction(Vec<Term>),
}

/// A REGRESS/LOGISTIC model specification (v1.2 plan Task 4).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
pub struct ModelSpec {
    /// Outcome column.
    pub dependent: String,
    /// Model terms in command order.
    pub terms: Vec<Term>,
    /// REGRESS weight column, or `None`.
    pub weight: Option<String>,
    /// Whether an intercept column is present.
    pub intercept: bool,
    /// Confidence level in `(0, 1)`.
    pub conf: f64,
}

/// A complete-case design after listwise deletion. `x` is row-major
/// (`n_used` rows × `names.len()` estimable columns); pivot-dropped
/// aliased columns are in `dropped`, not in `x`.
#[derive(Clone, Debug, PartialEq)]
pub struct Design {
    /// Design matrix rows.
    pub x: Vec<Vec<f64>>,
    /// Outcome values.
    pub y: Vec<f64>,
    /// Positive row weights (`1` when unweighted).
    pub w: Vec<f64>,
    /// Estimable column names in model order.
    pub names: Vec<String>,
    /// Rows surviving listwise deletion.
    pub n_used: usize,
    /// Aliased column names dropped by the QR pivot rule.
    pub dropped: Vec<String>,
}

fn type_mismatch(variable: &str, expected: &str, found: &ColumnData) -> EngineError {
    EngineError::TypeMismatch {
        variable: variable.to_string(),
        expected: expected.to_string(),
        found: format!("{:?}", data_type(found)),
    }
}

fn data_type(data: &ColumnData) -> crate::dataset::ValueType {
    data.value_type()
}

fn numeric_cell(variable: &str, data: &ColumnData, row: usize) -> Result<Option<f64>, EngineError> {
    match cell(data, row) {
        None => Ok(None),
        Some(Cell::T(_)) | Some(Cell::B(_)) => Err(type_mismatch(
            variable,
            "Integer, Real, Date, Time or DateTime",
            data,
        )),
        Some(c) => Ok(Some(c.numeric())),
    }
}

fn outcome_cell(variable: &str, data: &ColumnData, row: usize) -> Result<Option<f64>, EngineError> {
    match cell(data, row) {
        None => Ok(None),
        Some(Cell::B(v)) => Ok(Some(if v { 1.0 } else { 0.0 })),
        Some(Cell::T(_)) => Err(type_mismatch(
            variable,
            "Integer, Real, Boolean, Date, Time or DateTime",
            data,
        )),
        Some(c) => Ok(Some(c.numeric())),
    }
}

fn levels(values: &[Cell]) -> Vec<Cell> {
    let mut out = values.to_vec();
    out.sort_by(cell_cmp);
    out.dedup();
    out
}

struct ColumnDef {
    name: String,
    values: Vec<f64>,
}

fn expand_term(term: &Term, ds: &Dataset, rows: &[usize]) -> Result<Vec<ColumnDef>, EngineError> {
    match term {
        Term::Var(text) => {
            let (name, forced) = split_var(text);
            let col = ds.column(name)?;
            let categorical =
                forced || matches!(col.data, ColumnData::Text(_) | ColumnData::Boolean(_));
            if !categorical {
                let mut values = Vec::with_capacity(rows.len());
                for &row in rows {
                    values.push(numeric_cell(name, &col.data, row)?.ok_or(
                        EngineError::InvalidOptions {
                            reason: format!("missing value survived listwise deletion in {name}"),
                        },
                    )?);
                }
                return Ok(vec![ColumnDef {
                    name: name.to_string(),
                    values,
                }]);
            }
            let mut seen = Vec::new();
            for &row in rows {
                if let Some(c) = cell(&col.data, row) {
                    if !seen.iter().any(|v| v == &c) {
                        seen.push(c);
                    }
                }
            }
            let lev = levels(&seen);
            let mut out = Vec::new();
            for level in lev.get(1..).unwrap_or(&[]) {
                let mut values = Vec::with_capacity(rows.len());
                for &row in rows {
                    values.push(if cell(&col.data, row).as_ref() == Some(level) {
                        1.0
                    } else {
                        0.0
                    });
                }
                out.push(ColumnDef {
                    name: format!("{name}={}", level.label()),
                    values,
                });
            }
            Ok(out)
        }
        Term::Level { var, level } => {
            let col = ds.column(var)?;
            let mut values = Vec::with_capacity(rows.len());
            let mut found = false;
            for &row in rows {
                let hit = cell(&col.data, row).is_some_and(|c| {
                    let yes = c.label() == *level;
                    found |= yes;
                    yes
                });
                values.push(if hit { 1.0 } else { 0.0 });
            }
            if !found {
                return Err(EngineError::InvalidOptions {
                    reason: format!("level {level:?} of {var} is absent after listwise deletion"),
                });
            }
            Ok(vec![ColumnDef {
                name: format!("{var}={level}"),
                values,
            }])
        }
        Term::Interaction(parts) => {
            let Some((first, rest)) = parts.split_first() else {
                return Err(EngineError::InvalidOptions {
                    reason: "empty interaction".to_string(),
                });
            };
            let mut acc = expand_term(first, ds, rows)?;
            for part in rest {
                let rhs = expand_term(part, ds, rows)?;
                let mut next = Vec::new();
                for a in &acc {
                    for b in &rhs {
                        next.push(ColumnDef {
                            name: format!("{}*{}", a.name, b.name),
                            values: a.values.iter().zip(&b.values).map(|(x, y)| x * y).collect(),
                        });
                    }
                }
                acc = next;
            }
            Ok(acc)
        }
    }
}

/// Builds the complete-case design matrix and drops pivot-selected
/// aliased columns at R's QR tolerance `1e-7`.
pub fn design(view: &Dataset, spec: &ModelSpec) -> Result<Design, EngineError> {
    if !(spec.conf > 0.0 && spec.conf < 1.0) {
        return Err(EngineError::InvalidOptions {
            reason: "model confidence level must be in (0, 1)".to_string(),
        });
    }
    let dep_col = view.column(&spec.dependent)?;
    if matches!(dep_col.data, ColumnData::Text(_)) {
        return Err(type_mismatch(
            &spec.dependent,
            "Integer, Real, Boolean, Date, Time or DateTime",
            &dep_col.data,
        ));
    }
    let mut variables = BTreeSet::new();
    variables.insert(spec.dependent.clone());
    for term in &spec.terms {
        term_vars(term, &mut variables);
    }
    if let Some(weight) = &spec.weight {
        variables.insert(weight.clone());
    }
    for variable in &variables {
        view.column(variable)?;
    }

    let weight_col = match &spec.weight {
        Some(name) => Some((name.clone(), view.column(name)?.data.clone())),
        None => None,
    };
    let mut rows = Vec::new();
    for row in 0..view.row_count() {
        let complete = variables.iter().all(|name| {
            view.column(name)
                .is_ok_and(|col| cell(&col.data, row).is_some())
        });
        if complete {
            rows.push(row);
        }
    }

    let mut y = Vec::with_capacity(rows.len());
    for &row in &rows {
        y.push(outcome_cell(&spec.dependent, &dep_col.data, row)?.ok_or(
            EngineError::InvalidOptions {
                reason: "missing outcome survived listwise deletion".to_string(),
            },
        )?);
    }
    let mut w = vec![1.0; rows.len()];
    if let Some((name, data)) = weight_col {
        for (i, &row) in rows.iter().enumerate() {
            let value = numeric_cell(&name, &data, row)?.ok_or(EngineError::InvalidOptions {
                reason: "missing weight survived listwise deletion".to_string(),
            })?;
            if value.partial_cmp(&0.0) != Some(Ordering::Greater) {
                return Err(EngineError::InvalidOptions {
                    reason: format!("weight variable {name} has a non-positive value"),
                });
            }
            w[i] = value;
        }
    }

    let mut names = Vec::new();
    let mut columns: Vec<Vec<f64>> = Vec::new();
    if spec.intercept {
        names.push("(intercept)".to_string());
        columns.push(vec![1.0; rows.len()]);
    }
    for term in &spec.terms {
        for def in expand_term(term, view, &rows)? {
            names.push(def.name);
            columns.push(def.values);
        }
    }

    let p = columns.len();
    let mut xw = vec![0.0; rows.len() * p];
    for (j, col) in columns.iter().enumerate() {
        for (i, value) in col.iter().enumerate() {
            xw[i + j * rows.len()] = value * libm::sqrt(w[i]);
        }
    }
    let scan_y = vec![0.0; rows.len()];
    let scan = qr::least_squares(xw, rows.len(), p, &scan_y, 1e-7);
    let aliased: BTreeSet<usize> = scan.pivot[scan.rank..].iter().copied().collect();
    let mut dropped = Vec::new();
    let mut keep_names = Vec::new();
    let mut keep_columns = Vec::new();
    for j in 0..p {
        if aliased.contains(&j) {
            dropped.push(names[j].clone());
        } else {
            keep_names.push(names[j].clone());
            keep_columns.push(columns[j].clone());
        }
    }
    let mut x = vec![vec![0.0; keep_columns.len()]; rows.len()];
    for (i, row) in x.iter_mut().enumerate() {
        for (j, col) in keep_columns.iter().enumerate() {
            row[j] = col[i];
        }
    }

    Ok(Design {
        x,
        y,
        w,
        names: keep_names,
        n_used: rows.len(),
        dropped,
    })
}

/// Term-name map used by model output code; kept here so every
/// producer uses one deterministic ordering.
pub(crate) fn ordered_terms(names: &[String], dropped: &[String]) -> BTreeMap<String, bool> {
    let mut out = BTreeMap::new();
    for name in names {
        out.insert(name.clone(), false);
    }
    for name in dropped {
        out.insert(name.clone(), true);
    }
    out
}
