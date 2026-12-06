//! XLSForm parsing (v1.2 spec §6.2): the `survey`, `choices` and
//! `settings` sheets become [`FormSpec`] metadata. Unsupported question
//! types are kept as text with their source type recorded; malformed
//! required structure is `xlsform_invalid`, never a panic.

use crate::tabular::{self, Table};
use crate::{
    xlsform_invalid, ChoiceSpec, FieldKind, FieldSpec, FormDatasetSpec, FormKind, FormSpec,
    ImportError,
};
use epiora_core::dataset::ValueType;
use std::collections::{BTreeMap, HashSet};

/// Parses XLSForm workbook bytes into a [`FormSpec`].
pub fn parse(bytes: &[u8]) -> Result<FormSpec, ImportError> {
    let tables = tabular::xlsx_tables(bytes).map_err(|e| xlsform_invalid(format!("xlsx: {e}")))?;
    let survey =
        table(&tables, "survey").ok_or_else(|| xlsform_invalid("workbook has no survey sheet"))?;
    let settings = table(&tables, "settings")
        .map(Settings::parse)
        .unwrap_or_default();
    let choices = match table(&tables, "choices") {
        Some(t) => parse_choices(t, &settings)?,
        None => BTreeMap::new(),
    };
    parse_survey(survey, &choices, &settings)
}

fn table<'a>(tables: &'a [Table], name: &str) -> Option<&'a Table> {
    tables.iter().find(|t| t.name.eq_ignore_ascii_case(name))
}

#[derive(Default)]
struct Settings {
    form_id: Option<String>,
    version: Option<String>,
    default_language: Option<String>,
}

impl Settings {
    fn parse(table: &Table) -> Self {
        let row = 0;
        let get = |name: &str| {
            column(table, name).and_then(|c| {
                let v = table.cell(row, c).trim();
                if v.is_empty() {
                    None
                } else {
                    Some(v.to_string())
                }
            })
        };
        Self {
            form_id: get("form_id"),
            version: get("version"),
            default_language: get("default_language").map(|s| language_code(&s)),
        }
    }
}

fn column(table: &Table, name: &str) -> Option<usize> {
    table
        .headers
        .iter()
        .position(|h| h.trim().eq_ignore_ascii_case(name))
}

fn parse_survey(
    survey: &Table,
    choices: &BTreeMap<String, Vec<ChoiceSpec>>,
    settings: &Settings,
) -> Result<FormSpec, ImportError> {
    let type_col =
        column(survey, "type").ok_or_else(|| xlsform_invalid("survey sheet has no type column"))?;
    let name_col =
        column(survey, "name").ok_or_else(|| xlsform_invalid("survey sheet has no name column"))?;
    let label_cols = label_columns(survey);
    let root_name = settings
        .form_id
        .clone()
        .unwrap_or_else(|| "main".to_string());
    let mut datasets = vec![FormDatasetSpec {
        name: root_name.clone(),
        parent: None,
        fields: Vec::new(),
    }];
    let mut stack = vec![0usize];
    for row in 0..survey.rows.len() {
        let source_type = survey.cell(row, type_col).trim();
        if source_type.is_empty() {
            continue;
        }
        let name = survey.cell(row, name_col).trim();
        let lower = source_type.to_ascii_lowercase();
        if is_begin_repeat(&lower) {
            if name.is_empty() {
                return Err(xlsform_invalid("begin_repeat without a name"));
            }
            let parent = *stack
                .last()
                .ok_or_else(|| xlsform_invalid("repeat stack underflow"))?;
            let parent_name = datasets
                .get(parent)
                .map(|d| d.name.clone())
                .ok_or_else(|| xlsform_invalid("repeat parent missing"))?;
            datasets.push(FormDatasetSpec {
                name: name.to_string(),
                parent: Some(parent_name),
                fields: Vec::new(),
            });
            stack.push(datasets.len() - 1);
            continue;
        }
        if is_end_repeat(&lower) {
            if stack.len() <= 1 {
                return Err(xlsform_invalid("end_repeat outside a repeat"));
            }
            let ending = datasets
                .get(*stack.last().unwrap_or(&0))
                .map(|d| d.name.clone())
                .unwrap_or_default();
            if !name.is_empty() && name != ending {
                return Err(xlsform_invalid(format!(
                    "end_repeat {name} does not match begin_repeat {ending}"
                )));
            }
            stack.pop();
            continue;
        }
        if is_begin_group(&lower) || is_end_group(&lower) {
            continue;
        }
        if name.is_empty() {
            return Err(xlsform_invalid(format!("{source_type} row without a name")));
        }
        let (label, translations) = labels(survey, row, &label_cols, settings);
        let fields = make_fields(source_type, name, label, translations, choices, &datasets)?;
        let current = *stack
            .last()
            .ok_or_else(|| xlsform_invalid("repeat stack underflow"))?;
        datasets
            .get_mut(current)
            .ok_or_else(|| xlsform_invalid("repeat dataset missing"))?
            .fields
            .extend(fields);
    }
    if stack.len() != 1 {
        return Err(xlsform_invalid("a repeat group is not closed"));
    }
    validate_unique(&datasets)?;
    Ok(FormSpec {
        kind: FormKind::XlsForm,
        name: root_name,
        version: settings.version.clone(),
        datasets,
    })
}

fn is_begin_repeat(lower: &str) -> bool {
    lower == "begin_repeat" || lower == "begin repeat" || lower == "begin-repeat"
}

fn is_end_repeat(lower: &str) -> bool {
    lower == "end_repeat" || lower == "end repeat" || lower == "end-repeat"
}

fn is_begin_group(lower: &str) -> bool {
    lower == "begin_group" || lower == "begin group" || lower == "begin-group"
}

fn is_end_group(lower: &str) -> bool {
    lower == "end_group" || lower == "end group" || lower == "end-group"
}

fn make_fields(
    source_type: &str,
    name: &str,
    label: Option<String>,
    translations: BTreeMap<String, String>,
    choices: &BTreeMap<String, Vec<ChoiceSpec>>,
    datasets: &[FormDatasetSpec],
) -> Result<Vec<FieldSpec>, ImportError> {
    let mut parts = source_type.split_whitespace();
    let kind_word = parts.next().unwrap_or("").to_ascii_lowercase();
    let list = parts.next().unwrap_or("").to_string();
    let base = |value_type, kind, source_name: &str| FieldSpec {
        name: name.to_string(),
        source_name: source_name.to_string(),
        value_type,
        label,
        translations,
        choices: Vec::new(),
        kind,
        form: None,
        source_type: source_type.trim().to_string(),
        validation: None,
        system: false,
    };
    match kind_word.as_str() {
        "select_one" | "select_multiple" if list.is_empty() => Err(xlsform_invalid(format!(
            "{kind_word} field {name} has no choice list"
        ))),
        "select_one" => {
            let list_choices = choices.get(&list).cloned().unwrap_or_default();
            if list_choices.is_empty() {
                return Err(xlsform_invalid(format!(
                    "select_one field {name} uses missing choice list {list}"
                )));
            }
            let value_type = if list_choices.iter().all(|c| c.code.parse::<i64>().is_ok()) {
                ValueType::Integer
            } else {
                ValueType::Text
            };
            let mut field = base(value_type, FieldKind::SelectOne, name);
            field.choices = list_choices;
            Ok(vec![field])
        }
        "select_multiple" => {
            let list_choices = choices.get(&list).cloned().unwrap_or_default();
            if list_choices.is_empty() {
                return Err(xlsform_invalid(format!(
                    "select_multiple field {name} uses missing choice list {list}"
                )));
            }
            let mut original = base(ValueType::Text, FieldKind::SelectMultipleOriginal, name);
            original.choices = list_choices.clone();
            let mut out = vec![original];
            for choice in list_choices {
                out.push(FieldSpec {
                    name: format!("{name}__{}", choice.code),
                    source_name: format!("{name}__{}", choice.code),
                    value_type: ValueType::Boolean,
                    label: Some(choice.label.clone()),
                    translations: choice.translations.clone(),
                    choices: Vec::new(),
                    kind: FieldKind::SelectMultipleChoice {
                        source: name.to_string(),
                        code: choice.code.clone(),
                    },
                    form: None,
                    source_type: source_type.trim().to_string(),
                    validation: None,
                    system: false,
                });
            }
            Ok(out)
        }
        scalar => {
            let value_type = match scalar {
                "integer" | "int" => ValueType::Integer,
                "decimal" | "number" | "numeric" => ValueType::Real,
                "date" => ValueType::Date,
                "time" => ValueType::Time,
                "datetime" => ValueType::DateTime,
                _ => ValueType::Text,
            };
            let mut field = base(value_type, FieldKind::Scalar, name);
            // XLSForm has no separate validation column; retaining the
            // source spelling is what lets the mapper report unsupported
            // types rather than dropping them.
            field.source_type = source_type.trim().to_string();
            let _ = datasets; // keeps the helper signature symmetric across formats
            Ok(vec![field])
        }
    }
}

fn parse_choices(
    table: &Table,
    settings: &Settings,
) -> Result<BTreeMap<String, Vec<ChoiceSpec>>, ImportError> {
    let list_col = column(table, "list_name")
        .ok_or_else(|| xlsform_invalid("choices sheet has no list_name column"))?;
    let name_col =
        column(table, "name").ok_or_else(|| xlsform_invalid("choices sheet has no name column"))?;
    let label_cols = label_columns(table);
    let mut out: BTreeMap<String, Vec<ChoiceSpec>> = BTreeMap::new();
    for row in 0..table.rows.len() {
        let list = table.cell(row, list_col).trim();
        let code = table.cell(row, name_col).trim();
        if list.is_empty() && code.is_empty() {
            continue;
        }
        if list.is_empty() || code.is_empty() {
            return Err(xlsform_invalid(
                "choices row must have both list_name and name",
            ));
        }
        let (label, translations) = labels(table, row, &label_cols, settings);
        out.entry(list.to_string()).or_default().push(ChoiceSpec {
            code: code.to_string(),
            label: label.unwrap_or_else(|| code.to_string()),
            translations,
        });
    }
    Ok(out)
}

/// Label columns as `(column, language)`; `None` is the plain `label`
/// column, `Some` is a `label::Language (code)` column's code.
fn label_columns(table: &Table) -> Vec<(usize, Option<String>)> {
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
fn labels(
    table: &Table,
    row: usize,
    columns: &[(usize, Option<String>)],
    settings: &Settings,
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
                if settings.default_language.as_ref() == Some(language) {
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
fn language_code(text: &str) -> String {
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

fn validate_unique(datasets: &[FormDatasetSpec]) -> Result<(), ImportError> {
    for dataset in datasets {
        let mut seen = HashSet::new();
        for field in &dataset.fields {
            if !seen.insert(field.name.clone()) {
                return Err(xlsform_invalid(format!(
                    "duplicate field {} in dataset {}",
                    field.name, dataset.name
                )));
            }
        }
    }
    Ok(())
}
