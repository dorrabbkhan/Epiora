//! REDCap data-dictionary CSV parsing (v1.2 spec §6.2): field types,
//! labels, choice lists and text validation become [`FormSpec`]
//! metadata. Checkbox fields are represented as their original combined
//! field plus one yes/no generated field per choice.

use crate::tabular;
use crate::{
    redcap_invalid, ChoiceSpec, FieldKind, FieldSpec, FormDatasetSpec, FormKind, FormSpec,
    ImportError,
};
use epiora_core::dataset::ValueType;
use std::collections::{BTreeMap, HashSet};

/// Parses REDCap data-dictionary CSV bytes into a [`FormSpec`].
pub fn parse(csv: &[u8]) -> Result<FormSpec, ImportError> {
    let table =
        tabular::csv_table("dictionary", csv).map_err(|e| redcap_invalid(format!("csv: {e}")))?;
    let name_col = find(&table.headers, "variablefieldname")
        .ok_or_else(|| redcap_invalid("dictionary has no Variable / Field Name column"))?;
    let form_col = find(&table.headers, "formname");
    let type_col = find(&table.headers, "fieldtype")
        .ok_or_else(|| redcap_invalid("dictionary has no Field Type column"))?;
    let label_col = find(&table.headers, "fieldlabel");
    let choices_col = find(&table.headers, "choicescalculationsorsliderlabels");
    let validation_col = find(&table.headers, "textvalidationtypeorshowslidernumber");

    let mut fields = Vec::new();
    for row in 0..table.rows.len() {
        let name = table.cell(row, name_col).trim();
        if name.is_empty() {
            continue;
        }
        let field_type = table.cell(row, type_col).trim();
        if field_type.is_empty() {
            return Err(redcap_invalid(format!("field {name} has no field type")));
        }
        let label = label_col
            .map(|c| table.cell(row, c).trim().to_string())
            .filter(|s| !s.is_empty());
        let form = form_col
            .map(|c| table.cell(row, c).trim().to_string())
            .filter(|s| !s.is_empty());
        let validation = validation_col
            .map(|c| table.cell(row, c).trim().to_string())
            .filter(|s| !s.is_empty());
        let choices = choices_col
            .map(|c| parse_choices(table.cell(row, c)))
            .unwrap_or_default();
        fields.extend(make_fields(
            name, field_type, label, form, validation, choices,
        ));
    }
    if fields.is_empty() {
        return Err(redcap_invalid("dictionary has no fields"));
    }
    let mut seen = HashSet::new();
    for field in &fields {
        if !seen.insert(field.name.clone()) {
            return Err(redcap_invalid(format!(
                "duplicate output field {}",
                field.name
            )));
        }
    }
    Ok(FormSpec {
        kind: FormKind::RedcapDictionary,
        name: "redcap".to_string(),
        version: None,
        datasets: vec![FormDatasetSpec {
            name: "redcap".to_string(),
            parent: None,
            fields,
        }],
    })
}

/// REDCap's long headers are matched by lowercase alphanumeric text so
/// small spacing and slash differences do not matter.
fn find(headers: &[String], wanted: &str) -> Option<usize> {
    headers.iter().position(|h| alphanumeric(h) == wanted)
}

fn alphanumeric(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// Parses REDCap's `code, label | code, label` choice syntax. Pieces
/// without a comma become a code whose label is the code itself.
fn parse_choices(raw: &str) -> Vec<ChoiceSpec> {
    raw.split('|')
        .filter_map(|piece| {
            let piece = piece.trim();
            if piece.is_empty() {
                return None;
            }
            let mut parts = piece.splitn(2, ',');
            let code = parts.next().unwrap_or("").trim();
            if code.is_empty() {
                return None;
            }
            let label = parts.next().map(str::trim).unwrap_or(code);
            Some(ChoiceSpec {
                code: code.to_string(),
                label: label.to_string(),
                translations: BTreeMap::new(),
            })
        })
        .collect()
}

fn make_fields(
    name: &str,
    field_type: &str,
    label: Option<String>,
    form: Option<String>,
    validation: Option<String>,
    choices: Vec<ChoiceSpec>,
) -> Vec<FieldSpec> {
    let lower = field_type.to_ascii_lowercase();
    let field = |name: &str,
                 source_name: &str,
                 value_type: ValueType,
                 kind: FieldKind,
                 label: Option<String>| FieldSpec {
        name: name.to_string(),
        source_name: source_name.to_string(),
        group_path: Vec::new(),
        value_type,
        label,
        translations: BTreeMap::new(),
        choices: Vec::new(),
        kind,
        form: form.clone(),
        source_type: lower.clone(),
        validation: validation.clone(),
        system: false,
    };
    match lower.as_str() {
        "checkbox" => {
            let mut original = field(
                name,
                "",
                ValueType::Text,
                FieldKind::SelectMultipleOriginal,
                label,
            );
            original.choices = choices.clone();
            let mut out = vec![original];
            for choice in choices {
                let column = format!("{name}___{}", choice.code);
                out.push(FieldSpec {
                    name: column.clone(),
                    source_name: column,
                    group_path: Vec::new(),
                    value_type: ValueType::Boolean,
                    label: Some(choice.label.clone()),
                    translations: BTreeMap::new(),
                    choices: Vec::new(),
                    kind: FieldKind::SelectMultipleChoice {
                        source: name.to_string(),
                        code: choice.code.clone(),
                    },
                    form: form.clone(),
                    source_type: lower.clone(),
                    validation: validation.clone(),
                    system: false,
                });
            }
            out
        }
        "radio" | "dropdown" => {
            let value_type = if choices.iter().all(|c| c.code.parse::<i64>().is_ok()) {
                ValueType::Integer
            } else {
                ValueType::Text
            };
            let mut f = field(name, name, value_type, FieldKind::SelectOne, label);
            f.choices = choices;
            vec![f]
        }
        "yesno" | "truefalse" => vec![field(
            name,
            name,
            ValueType::Boolean,
            FieldKind::Scalar,
            label,
        )],
        _ => {
            let value_type = match validation.as_deref().unwrap_or("") {
                v if v.starts_with("date_") => ValueType::Date,
                v if v.starts_with("datetime_") => ValueType::DateTime,
                "time" | "time_hh_mm_ss" => ValueType::Time,
                "integer" => ValueType::Integer,
                "number" => ValueType::Real,
                _ => ValueType::Text,
            };
            vec![field(name, name, value_type, FieldKind::Scalar, label)]
        }
    }
}
