//! Scalar conversion from export text into Epiora's typed column
//! values. Empty cells are missing; non-empty values that do not fit
//! the target type are missing and counted for the import report.
//! Nothing reads the clock, environment or locale.

use crate::FieldSpec;
use epiora_core::dataset::{ColumnData, Value};

/// Converts every raw cell of one column. Returned data always has the
/// input length; the second tuple element counts non-empty invalid
/// values coerced to missing.
pub(crate) fn column_data(cells: &[Option<String>], field: &FieldSpec) -> (ColumnData, u64) {
    let mut invalid = 0u64;
    let mut integers = Vec::with_capacity(cells.len());
    let mut reals = Vec::with_capacity(cells.len());
    let mut texts = Vec::with_capacity(cells.len());
    let mut booleans = Vec::with_capacity(cells.len());
    let mut dates = Vec::with_capacity(cells.len());
    let mut times = Vec::with_capacity(cells.len());
    let mut datetimes = Vec::with_capacity(cells.len());
    for cell in cells {
        let parsed = parse_cell(cell.as_deref(), field);
        if parsed == Parsed::Invalid {
            invalid += 1;
        }
        let value = match parsed {
            Parsed::Missing | Parsed::Invalid => None,
            Parsed::Value(v) => Some(v),
        };
        match field.value_type {
            epiora_core::dataset::ValueType::Integer => integers.push(match value {
                Some(Value::Integer(v)) => Some(v),
                _ => None,
            }),
            epiora_core::dataset::ValueType::Real => reals.push(match value {
                Some(Value::Real(v)) => Some(v),
                _ => None,
            }),
            epiora_core::dataset::ValueType::Text => texts.push(match value {
                Some(Value::Text(v)) => Some(v),
                _ => None,
            }),
            epiora_core::dataset::ValueType::Boolean => booleans.push(match value {
                Some(Value::Boolean(v)) => Some(v),
                _ => None,
            }),
            epiora_core::dataset::ValueType::Date => dates.push(match value {
                Some(Value::Date(v)) => Some(v),
                _ => None,
            }),
            epiora_core::dataset::ValueType::Time => times.push(match value {
                Some(Value::Time(v)) => Some(v),
                _ => None,
            }),
            epiora_core::dataset::ValueType::DateTime => datetimes.push(match value {
                Some(Value::DateTime(v)) => Some(v),
                _ => None,
            }),
        }
    }
    let data = match field.value_type {
        epiora_core::dataset::ValueType::Integer => ColumnData::Integer(integers),
        epiora_core::dataset::ValueType::Real => ColumnData::Real(reals),
        epiora_core::dataset::ValueType::Text => ColumnData::Text(texts),
        epiora_core::dataset::ValueType::Boolean => ColumnData::Boolean(booleans),
        epiora_core::dataset::ValueType::Date => ColumnData::Date(dates),
        epiora_core::dataset::ValueType::Time => ColumnData::Time(times),
        epiora_core::dataset::ValueType::DateTime => ColumnData::DateTime(datetimes),
    };
    (data, invalid)
}

#[derive(Clone, Debug, PartialEq)]
enum Parsed {
    Missing,
    Invalid,
    Value(Value),
}

fn parse_cell(cell: Option<&str>, field: &FieldSpec) -> Parsed {
    let raw = cell.unwrap_or("");
    let s = raw.trim();
    if s.is_empty() {
        return Parsed::Missing;
    }
    let value = match field.value_type {
        epiora_core::dataset::ValueType::Integer => s.parse::<i64>().ok().map(Value::Integer),
        epiora_core::dataset::ValueType::Real => s
            .parse::<f64>()
            .ok()
            .filter(|v| v.is_finite())
            .map(Value::Real),
        epiora_core::dataset::ValueType::Text => Some(Value::Text(raw.to_string())),
        epiora_core::dataset::ValueType::Boolean => parse_bool(s).map(Value::Boolean),
        epiora_core::dataset::ValueType::Date => {
            parse_date(s, field.validation.as_deref()).map(Value::Date)
        }
        epiora_core::dataset::ValueType::Time => parse_time(s).map(Value::Time),
        epiora_core::dataset::ValueType::DateTime => {
            parse_datetime(s, field.validation.as_deref()).map(Value::DateTime)
        }
    };
    value.map_or(Parsed::Invalid, Parsed::Value)
}

fn parse_bool(s: &str) -> Option<bool> {
    match s.to_ascii_lowercase().as_str() {
        "true" | "yes" | "1" | "checked" => Some(true),
        "false" | "no" | "0" | "unchecked" => Some(false),
        _ => None,
    }
}

/// Parses a date. REDCap's validation chooses the ordering; XLSForm
/// dates and datetimes are ISO (`YYYY-MM-DD`).
fn parse_date(s: &str, validation: Option<&str>) -> Option<i32> {
    if has_iso_date_shape(s) {
        return parse_iso_date(s);
    }
    match validation.unwrap_or("date_ymd") {
        v if v.ends_with("mdy") => parse_dmy_order(s, true),
        v if v.ends_with("dmy") => parse_dmy_order(s, false),
        _ => parse_iso_date(s),
    }
}

/// REDCap raw exports write `YYYY-MM-DD` regardless of the dictionary's
/// display order; require the ISO shape so `03-07-2024` still uses the
/// validation's own order below.
fn has_iso_date_shape(s: &str) -> bool {
    let bytes = s.as_bytes();
    bytes.len() >= 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes[..4].iter().all(u8::is_ascii_digit)
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[8..10].iter().all(u8::is_ascii_digit)
}

fn parse_iso_date(s: &str) -> Option<i32> {
    let date = s.get(..10)?;
    let mut parts = date.split('-');
    let y = parts.next()?.parse::<i32>().ok()?;
    let m = parts.next()?.parse::<u32>().ok()?;
    let d = parts.next()?.parse::<u32>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    days_from_civil_checked(y, m, d)
}

/// Parses `M/D/YYYY` or `D/M/YYYY` (hyphens accepted too).
fn parse_dmy_order(s: &str, mdy: bool) -> Option<i32> {
    let sep = if s.contains('/') { '/' } else { '-' };
    let mut parts = s.split(sep);
    let first = parts.next()?.parse::<u32>().ok()?;
    let second = parts.next()?.parse::<u32>().ok()?;
    let y = parts.next()?.parse::<i32>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    let (m, d) = if mdy {
        (first, second)
    } else {
        (second, first)
    };
    days_from_civil_checked(y, m, d)
}

/// Parses a time of day as seconds since midnight. Fractional seconds are
/// accepted and truncated to whole seconds, matching this crate's DateTime
/// parsing. A trailing `Z` or numeric ISO zone is validated but not applied:
/// the value is the wall-clock time as written.
fn parse_time(s: &str) -> Option<i32> {
    let s = strip_iso_time_zone(s)?;
    let mut parts = s.split(':');
    let h = parts.next()?.parse::<u32>().ok()?;
    let m = parts.next()?.parse::<u32>().ok()?;
    let sec = match parts.next() {
        None => 0,
        Some(v) => parse_seconds(v)?,
    };
    if parts.next().is_some() || h > 23 || m > 59 || sec > 59 {
        return None;
    }
    Some((h * 3600 + m * 60 + sec) as i32)
}

fn parse_seconds(s: &str) -> Option<u32> {
    let bytes = s.as_bytes();
    if bytes.len() < 2 || !bytes[..2].iter().all(u8::is_ascii_digit) {
        return None;
    }
    let seconds = u32::from(bytes[0] - b'0') * 10 + u32::from(bytes[1] - b'0');
    match bytes.get(2) {
        None => Some(seconds),
        Some(b'.') if bytes.len() > 3 && bytes[3..].iter().all(u8::is_ascii_digit) => Some(seconds),
        _ => None,
    }
}

fn strip_iso_time_zone(s: &str) -> Option<&str> {
    if let Some(time) = s.strip_suffix('Z') {
        return Some(time);
    }
    if let Some(pos) = s.rfind(['+', '-']) {
        let zone = s.get(pos..)?;
        if !valid_numeric_zone(zone) {
            return None;
        }
        return s.get(..pos);
    }
    Some(s)
}

fn valid_numeric_zone(zone: &str) -> bool {
    let Some((hour, minute)) = numeric_zone_parts(zone) else {
        return false;
    };
    hour <= 23 && minute <= 59
}

fn numeric_zone_parts(zone: &str) -> Option<(u32, u32)> {
    let body = zone.get(1..)?;
    match body.len() {
        2 => Some((two_digits(body)?, 0)),
        4 => Some((two_digits(body.get(..2)?)?, two_digits(body.get(2..)?)?)),
        5 if body.as_bytes()[2] == b':' => {
            Some((two_digits(body.get(..2)?)?, two_digits(body.get(3..)?)?))
        }
        _ => None,
    }
}

fn two_digits(s: &str) -> Option<u32> {
    let bytes = s.as_bytes();
    if bytes.len() != 2 || !bytes.iter().all(u8::is_ascii_digit) {
        return None;
    }
    Some(u32::from(bytes[0] - b'0') * 10 + u32::from(bytes[1] - b'0'))
}

/// Parses a naive datetime (`YYYY-MM-DDTHH:MM[:SS]` or with a space).
/// A trailing `Z` or numeric zone designator is accepted but not used:
/// Epiora's DateTime type has no time zone (v1.1 spec §4.3).
fn parse_datetime(s: &str, validation: Option<&str>) -> Option<i64> {
    if has_iso_date_shape(s) {
        return parse_iso_datetime(s);
    }
    let order = validation.and_then(|v| {
        if v.ends_with("mdy") {
            Some(true)
        } else if v.ends_with("dmy") {
            Some(false)
        } else {
            None
        }
    });
    if let Some(mdy) = order {
        let mut pieces = s.split(['T', ' ']);
        let date = pieces.next()?;
        let time = pieces.next().unwrap_or("00:00:00");
        let days = parse_dmy_order(date, mdy)?;
        let secs = parse_time(time)?;
        return Some(i64::from(days) * 86_400 + i64::from(secs));
    }
    parse_iso_datetime(s)
}

fn parse_iso_datetime(s: &str) -> Option<i64> {
    let mut pieces = s.split(['T', ' ']);
    let date = pieces.next()?;
    let time = pieces.next().unwrap_or("00:00:00");
    let time = time.strip_suffix('Z').unwrap_or(time);
    let time = match (time.find('+'), time.rfind('-')) {
        (Some(pos), _) => time.get(..pos).unwrap_or(time),
        (_, Some(pos)) if pos > 2 => time.get(..pos).unwrap_or(time),
        _ => time,
    };
    let days = parse_iso_date(date)?;
    let secs = parse_time(time)?;
    Some(i64::from(days) * 86_400 + i64::from(secs))
}

fn days_from_civil_checked(y: i32, m: u32, d: u32) -> Option<i32> {
    if !(1..=12).contains(&m) || d == 0 || d > days_in_month(y, m) {
        return None;
    }
    days_from_civil(y, m, d)
}

fn days_in_month(y: i32, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap(y) => 29,
        2 => 28,
        _ => 0,
    }
}

fn is_leap(y: i32) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

/// Days since 1970-01-01 (Howard Hinnant's `days_from_civil`),
/// computed in `i64` so extreme input years cannot overflow.
fn days_from_civil(y: i32, m: u32, d: u32) -> Option<i32> {
    let y = if m <= 2 {
        i64::from(y) - 1
    } else {
        i64::from(y)
    };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (i64::from(m) + 9) % 12;
    let doy = (153 * mp + 2) / 5 + i64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    i32::try_from(era * 146_097 + doe - 719_468).ok()
}
