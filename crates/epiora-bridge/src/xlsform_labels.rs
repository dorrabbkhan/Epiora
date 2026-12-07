//! XLSForm label-column parsing: plain and translated labels, with the
//! configured default language promoted to the display label.

use crate::tabular::Table;
use std::collections::BTreeMap;

/// Label columns as `(column, language)`; `None` is the plain `label`
/// column, `Some` is a `label::Language (code)` column's code.
pub(crate) fn label_columns(table: &Table) -> Vec<(usize, Option<String>)> {
    table
        .headers
        .iter()
        .enumerate()
        .filter_map(|(i, h)| {
            let lower = h.trim().to_ascii_lowercase();
            if lower == "label" {
                Some((i, None))
            } else {
                lower
                    .strip_prefix("label::")
                    .map(|rest| (i, Some(language_code(rest))))
            }
        })
        .collect()
}

/// `(default label, other-language labels)` for one row. The plain
/// `label` column wins; otherwise the configured default language wins;
/// otherwise the first non-empty translation in column order becomes
/// the display label while all non-default labels remain in metadata.
pub(crate) fn labels(
    table: &Table,
    row: usize,
    columns: &[(usize, Option<String>)],
    default_language: Option<&str>,
) -> (Option<String>, BTreeMap<String, String>) {
    let mut plain = None;
    let mut first = None;
    let mut translations = BTreeMap::new();
    let mut default_translation = None;
    for &(column, ref language) in columns {
        let value = table.cell(row, column).trim();
        if value.is_empty() {
            continue;
        }
        if first.is_none() {
            first = Some(value.to_string());
        }
        match language {
            None => plain = Some(value.to_string()),
            Some(language) => {
                if default_language == Some(language.as_str()) {
                    default_translation = Some(value.to_string());
                } else {
                    translations.insert(language.clone(), value.to_string());
                }
            }
        }
    }
    let default = plain.or(default_translation).or(first);
    (default, translations)
}

/// Extracts `en` from both `English (en)` and a bare language tag.
pub(crate) fn language_code(text: &str) -> String {
    let text = text.trim();
    if let Some(open) = text.rfind('(') {
        if let Some(close) = text.rfind(')') {
            if close > open {
                return text
                    .get(open + 1..close)
                    .unwrap_or(text)
                    .trim()
                    .to_ascii_lowercase();
            }
        }
    }
    text.to_ascii_lowercase()
}
