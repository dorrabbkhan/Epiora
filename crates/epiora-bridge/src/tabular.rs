//! Small in-memory tabular readers shared by the form parsers and the
//! export mapper: XLSX workbooks (all sheets), one CSV file, and a zip
//! of CSV files. Everything is already in memory; no path in a zip is
//! ever written to disk.

use calamine::{Data, Reader, Xlsx};
use std::io::Cursor;
use std::io::Read;

/// One rectangular table of UTF-8 cell text.
#[derive(Clone, Debug)]
pub(crate) struct Table {
    /// Sheet or file-stem name.
    pub(crate) name: String,
    /// Header row, trimmed.
    pub(crate) headers: Vec<String>,
    /// Data rows, each the same width as `headers` when the source is
    /// well-formed; accessors tolerate short rows.
    pub(crate) rows: Vec<Vec<String>>,
}

impl Table {
    /// The trimmed text at `(row, column)`, empty when absent.
    pub(crate) fn cell(&self, row: usize, column: usize) -> &str {
        self.rows
            .get(row)
            .and_then(|r| r.get(column))
            .map_or("", String::as_str)
            .trim()
    }

    /// Finds a source column. Matching is exact first, then
    /// case/separator-insensitive, then the final XPath segment. This
    /// covers both `meta/instanceID` and flattened `meta_instanceID`
    /// exports without guessing across two different columns.
    pub(crate) fn find_column(&self, source: &str) -> Option<usize> {
        let source = source.trim();
        if source.is_empty() {
            return None;
        }
        if let Some(i) = self.headers.iter().position(|h| h == source) {
            return Some(i);
        }
        let wanted = normalise(source);
        if let Some(i) = self.headers.iter().position(|h| normalise(h) == wanted) {
            return Some(i);
        }
        let leaf = source.rsplit(['/', '\\']).next().unwrap_or(source).trim();
        if leaf != source {
            let leaf = normalise(leaf);
            return self
                .headers
                .iter()
                .position(|h| normalise(final_segment(h)) == leaf);
        }
        None
    }

    /// The values of one column in row order.
    pub(crate) fn column_values(&self, column: usize, rows: &[usize]) -> Vec<String> {
        rows.iter()
            .map(|&r| self.cell(r, column).to_string())
            .collect()
    }
}

fn final_segment(s: &str) -> &str {
    s.rsplit(['/', '\\']).next().unwrap_or(s)
}

fn normalise(s: &str) -> String {
    s.trim().to_lowercase().replace(['/', '\\', '-', ' '], "_")
}

/// Reads every sheet of an XLSX workbook into tables.
pub(crate) fn xlsx_tables(bytes: &[u8]) -> Result<Vec<Table>, String> {
    let mut wb = Xlsx::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let is_1904 = wb.has_1904_epoch();
    let names = wb.sheet_names();
    let mut tables = Vec::with_capacity(names.len());
    for name in names {
        let range = wb.worksheet_range(&name).map_err(|e| e.to_string())?;
        let width = range.width();
        let mut rows = Vec::with_capacity(range.height());
        for r in 0..range.height() {
            let mut row = Vec::with_capacity(width);
            for c in 0..width {
                let cell = range.get((r, c)).unwrap_or(&Data::Empty);
                row.push(cell_text(cell, is_1904));
            }
            rows.push(row);
        }
        tables.push(table_from_rows(&name, rows));
    }
    Ok(tables)
}

/// Builds a header/data table from rectangular rows, treating row 0 as
/// headers and trimming every cell.
fn table_from_rows(name: &str, mut rows: Vec<Vec<String>>) -> Table {
    if rows.is_empty() {
        return Table {
            name: name.to_string(),
            headers: Vec::new(),
            rows,
        };
    }
    let first = rows.first().cloned().unwrap_or_default();
    rows.remove(0);
    Table {
        name: name.to_string(),
        headers: first.iter().map(|h| h.trim().to_string()).collect(),
        rows,
    }
}

/// One calamine cell as text. Date-formatted integral serials become
/// ISO dates; serials with a time part become naive ISO datetimes.
fn cell_text(cell: &Data, is_1904: bool) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) | Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) if f.is_finite() => f.to_string(),
        Data::Float(_) => String::new(),
        Data::Bool(b) => {
            if *b {
                "true".to_string()
            } else {
                "false".to_string()
            }
        }
        Data::DateTime(dt) => excel_datetime_text(dt.as_f64(), is_1904).unwrap_or_default(),
        Data::Error(_) => String::new(),
    }
}

/// Excel serial → ISO date or naive datetime text. Serial 60 in the
/// 1900 system (Excel's phantom 1900-02-29) has no date.
fn excel_datetime_text(serial: f64, is_1904: bool) -> Option<String> {
    if !serial.is_finite() {
        return None;
    }
    let day_serial = serial.trunc();
    let days = serial_to_days(day_serial, is_1904)?;
    let date = days_to_iso(days);
    let frac = serial - day_serial;
    if frac == 0.0 {
        return Some(date);
    }
    let secs = (frac * 86_400.0).round();
    if !secs.is_finite() || secs < 0.0 || secs >= 86_400.0 {
        return Some(date);
    }
    let secs = secs as u32;
    Some(format!(
        "{date}T{:02}:{:02}:{:02}",
        secs / 3600,
        (secs % 3600) / 60,
        secs % 60
    ))
}

/// Integral Excel serial → days since 1970-01-01, with the 1900 leap
/// bug rule. Same conversion as `epiora-import`'s importer.
fn serial_to_days(serial: f64, is_1904: bool) -> Option<i32> {
    if serial.fract() != 0.0 || !serial.is_finite() {
        return None;
    }
    if serial < i64::MIN as f64 || serial > i64::MAX as f64 {
        return None;
    }
    let s = serial as i64;
    let days = if is_1904 {
        s.checked_sub(24_107)?
    } else if s == 60 {
        return None;
    } else if s < 60 {
        s.checked_sub(25_568)?
    } else {
        s.checked_sub(25_569)?
    };
    i32::try_from(days).ok()
}

/// Days since 1970-01-01 → `YYYY-MM-DD` (Howard Hinnant's
/// `civil_from_days`).
fn days_to_iso(z: i32) -> String {
    let z = i64::from(z) + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", y + i64::from(m <= 2), m, d)
}

/// Reads one UTF-8 CSV file into a table. The csv crate enforces a
/// rectangular shape; its error text is returned for the caller's
/// platform-specific error type.
pub(crate) fn csv_table(name: &str, bytes: &[u8]) -> Result<Table, String> {
    let text = std::str::from_utf8(bytes)
        .map_err(|e| format!("utf-8 decode: {e}"))?
        .strip_prefix('\u{feff}')
        .map_or_else(
            || std::str::from_utf8(bytes).unwrap_or("").to_string(),
            str::to_string,
        );
    let mut reader = csv::ReaderBuilder::new()
        .trim(csv::Trim::All)
        .from_reader(text.as_bytes());
    let headers = reader
        .headers()
        .map_err(|e| e.to_string())?
        .iter()
        .map(|h| h.trim().to_string())
        .collect();
    let mut rows = Vec::new();
    for record in reader.records() {
        let record = record.map_err(|e| e.to_string())?;
        rows.push(record.iter().map(|c| c.trim().to_string()).collect());
    }
    Ok(Table {
        name: name.to_string(),
        headers,
        rows,
    })
}

/// Reads every `.csv` member of a zip into a table named by its file
/// stem. Non-CSV members are ignored here; they are not data columns.
pub(crate) fn zip_tables(bytes: &[u8]) -> Result<Vec<Table>, String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut tables = Vec::new();
    for i in 0..archive.len() {
        let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = file.name().map_err(|e| e.to_string())?.into_owned();
        if name.ends_with('/') || !name.to_ascii_lowercase().ends_with(".csv") {
            continue;
        }
        let mut contents = Vec::new();
        file.read_to_end(&mut contents).map_err(|e| e.to_string())?;
        let stem = name
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or(&name)
            .strip_suffix(".csv")
            .unwrap_or_else(|| {
                name.rsplit(['/', '\\'])
                    .next()
                    .unwrap_or(&name)
                    .strip_suffix(".CSV")
                    .unwrap_or_else(|| name.rsplit(['/', '\\']).next().unwrap_or(&name))
            })
            .to_string();
        tables.push(csv_table(&stem, &contents)?);
    }
    Ok(tables)
}
