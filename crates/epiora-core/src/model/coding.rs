//! Regression categorical-cell coding and ordering. Split from
//! `design.rs` so each module stays single-purpose: this file owns
//! typed cell extraction, labels and the owner-approved reference
//! ordering; `design.rs` owns matrix assembly, deletion and aliasing.

use super::Term;
use crate::dataset::ColumnData;
use std::cmp::Ordering;
use std::collections::BTreeSet;

#[derive(Clone, Debug)]
pub(super) enum Cell {
    I(i64),
    R(f64),
    T(String),
    B(bool),
    D(i32),
    H(i32),
    U(i64),
}

impl Cell {
    pub(super) fn label(&self) -> String {
        match self {
            Self::I(v) => v.to_string(),
            Self::R(v) => ryu::Buffer::new().format_finite(*v).to_string(),
            Self::T(s) => s.clone(),
            Self::B(v) => if *v { "TRUE" } else { "FALSE" }.to_string(),
            Self::D(d) => iso_date(i64::from(*d)),
            Self::H(t) => clock_time(i64::from(*t)),
            Self::U(t) => format!(
                "{} {}",
                iso_date(t.div_euclid(86_400)),
                clock_time(t.rem_euclid(86_400))
            ),
        }
    }

    pub(super) fn numeric(&self) -> f64 {
        match self {
            Self::I(v) => *v as f64,
            Self::R(v) => *v,
            Self::D(v) => f64::from(*v),
            Self::H(v) => f64::from(*v),
            Self::U(v) => *v as f64,
            Self::B(v) => {
                if *v {
                    1.0
                } else {
                    0.0
                }
            }
            Self::T(_) => 0.0,
        }
    }
}

fn rank(cell: &Cell) -> u8 {
    match cell {
        Cell::I(_) => 0,
        Cell::R(_) => 1,
        Cell::T(_) => 2,
        Cell::B(_) => 3,
        Cell::D(_) => 4,
        Cell::H(_) => 5,
        Cell::U(_) => 6,
    }
}

pub(super) fn cell_cmp(a: &Cell, b: &Cell) -> Ordering {
    match (a, b) {
        (Cell::I(x), Cell::I(y)) => x.cmp(y),
        (Cell::R(x), Cell::R(y)) => x.total_cmp(y),
        (Cell::T(x), Cell::T(y)) => x.cmp(y),
        (Cell::B(x), Cell::B(y)) => x.cmp(y),
        (Cell::D(x), Cell::D(y)) => x.cmp(y),
        (Cell::H(x), Cell::H(y)) => x.cmp(y),
        (Cell::U(x), Cell::U(y)) => x.cmp(y),
        _ => rank(a).cmp(&rank(b)),
    }
}

impl PartialEq for Cell {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Cell::I(x), Cell::I(y)) => x == y,
            (Cell::R(x), Cell::R(y)) => x == y,
            (Cell::T(x), Cell::T(y)) => x == y,
            (Cell::B(x), Cell::B(y)) => x == y,
            (Cell::D(x), Cell::D(y)) => x == y,
            (Cell::H(x), Cell::H(y)) => x == y,
            (Cell::U(x), Cell::U(y)) => x == y,
            _ => false,
        }
    }
}

fn clock_time(t: i64) -> String {
    format!("{:02}:{:02}:{:02}", t / 3600, (t % 3600) / 60, t % 60)
}

fn iso_date(z: i64) -> String {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", y + i64::from(m <= 2), m, d)
}

pub(super) fn cell(data: &ColumnData, row: usize) -> Option<Cell> {
    match data {
        ColumnData::Integer(v) => v[row].map(Cell::I),
        ColumnData::Real(v) => v[row].map(Cell::R),
        ColumnData::Text(v) => v[row].clone().map(Cell::T),
        ColumnData::Boolean(v) => v[row].map(Cell::B),
        ColumnData::Date(v) => v[row].map(Cell::D),
        ColumnData::Time(v) => v[row].map(Cell::H),
        ColumnData::DateTime(v) => v[row].map(Cell::U),
    }
}

pub(super) fn split_var(name: &str) -> (&str, bool) {
    if name.len() > 2 && name.starts_with('(') && name.ends_with(')') {
        (&name[1..name.len() - 1], true)
    } else {
        (name, false)
    }
}

pub(super) fn term_vars(term: &Term, out: &mut BTreeSet<String>) {
    match term {
        Term::Var(name) => {
            out.insert(split_var(name).0.to_string());
        }
        Term::Level { var, .. } => {
            out.insert(var.clone());
        }
        Term::Interaction(parts) => {
            for part in parts {
                term_vars(part, out);
            }
        }
    }
}
