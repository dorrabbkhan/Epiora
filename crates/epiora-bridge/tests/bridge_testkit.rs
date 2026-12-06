#![allow(dead_code)]

use epiora_bridge::{records, xlsform, BridgeImport, FormSpec, RecordSource, ReportKind};
use epiora_core::dataset::{ColumnData, Dataset};
use std::io::{Cursor, Write};

pub fn sheet(rows: &[&[&str]]) -> Vec<Vec<String>> {
    rows.iter()
        .map(|row| row.iter().map(|s| (*s).to_string()).collect())
        .collect()
}

pub fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn cell_ref(row: usize, column: usize) -> String {
    let mut n = column + 1;
    let mut letters = String::new();
    while n > 0 {
        n -= 1;
        letters.insert(0, char::from(b'A' + (n % 26) as u8));
        n /= 26;
    }
    format!("{}{}", letters, row + 1)
}

pub fn zip_bytes(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    {
        let mut writer = zip::ZipWriter::new(Cursor::new(&mut out));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, bytes) in entries {
            writer.start_file(*name, options).expect("zip entry starts");
            writer.write_all(bytes).expect("zip entry writes");
        }
        writer.finish().expect("zip finishes");
    }
    out
}

pub fn xlsx(sheets: &[(&str, Vec<Vec<String>>)]) -> Vec<u8> {
    let mut content_types = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\
<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>\
<Default Extension=\"xml\" ContentType=\"application/xml\"/>\
<Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>",
    );
    let mut workbook = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\
<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" \
xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets>",
    );
    let mut rels = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\
<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">",
    );
    let mut entries: Vec<(String, Vec<u8>)> = Vec::new();
    for (index, (name, rows)) in sheets.iter().enumerate() {
        let sheet_number = index + 1;
        content_types.push_str(&format!(
            "<Override PartName=\"/xl/worksheets/sheet{sheet_number}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"
        ));
        workbook.push_str(&format!(
            "<sheet name=\"{}\" sheetId=\"{sheet_number}\" r:id=\"rId{sheet_number}\"/>",
            xml_escape(name)
        ));
        rels.push_str(&format!(
            "<Relationship Id=\"rId{sheet_number}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{sheet_number}.xml\"/>"
        ));
        let mut xml = String::from(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\
<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData>",
        );
        for (row_index, row) in rows.iter().enumerate() {
            xml.push_str(&format!("<row r=\"{}\">", row_index + 1));
            for (column_index, value) in row.iter().enumerate() {
                xml.push_str(&format!(
                    "<c r=\"{}\" t=\"inlineStr\"><is><t>{}</t></is></c>",
                    cell_ref(row_index, column_index),
                    xml_escape(value)
                ));
            }
            xml.push_str("</row>");
        }
        xml.push_str("</sheetData></worksheet>");
        entries.push((
            format!("xl/worksheets/sheet{sheet_number}.xml"),
            xml.into_bytes(),
        ));
    }
    content_types.push_str("</Types>");
    workbook.push_str("</sheets></workbook>");
    rels.push_str("</Relationships>");
    entries.extend([
        ("[Content_Types].xml".to_string(), content_types.into_bytes()),
        (
            "_rels/.rels".to_string(),
            b"<?xml version=\"1.0\" encoding=\"UTF-8\"?>\
<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/>\
</Relationships>"
                .to_vec(),
        ),
        ("xl/workbook.xml".to_string(), workbook.into_bytes()),
        ("xl/_rels/workbook.xml.rels".to_string(), rels.into_bytes()),
    ]);
    let refs: Vec<(&str, &[u8])> = entries
        .iter()
        .map(|(name, bytes)| (name.as_str(), bytes.as_slice()))
        .collect();
    zip_bytes(&refs)
}

pub fn simple_form() -> FormSpec {
    xlsform::parse(&xlsx(&[
        (
            "survey",
            sheet(&[&["type", "name", "label"], &["integer", "age", "Age"]]),
        ),
        ("settings", sheet(&[&["form_id"], &["main"]])),
    ]))
    .expect("simple xlsform parses")
}

pub fn group_form() -> FormSpec {
    xlsform::parse(&xlsx(&[
        (
            "survey",
            sheet(&[
                &["type", "name", "label"],
                &["begin_group", "grp", "Group"],
                &["integer", "age", "Age"],
                &["end_group", "grp", ""],
            ]),
        ),
        ("settings", sheet(&[&["form_id"], &["main"]])),
    ]))
    .expect("group xlsform parses")
}

pub fn nested_form() -> FormSpec {
    xlsform::parse(&xlsx(&[
        (
            "survey",
            sheet(&[
                &["type", "name", "label"],
                &["begin_repeat", "household", "Household"],
                &["integer", "hhnum", "Household number"],
                &["begin_repeat", "member", "Member"],
                &["integer", "member_age", "Member age"],
                &["end_repeat", "member", ""],
                &["end_repeat", "household", ""],
            ]),
        ),
        ("settings", sheet(&[&["form_id"], &["census"]])),
    ]))
    .expect("nested xlsform parses")
}

pub fn nested_odk_zip() -> Vec<u8> {
    zip_bytes(&[
        ("census.csv", b"KEY\nu1\n".as_slice()),
        (
            "census-household.csv",
            b"PARENT_KEY,KEY,hhnum\nu1,h1,1\nu1,h2,2\n".as_slice(),
        ),
        (
            "census-member.csv",
            b"PARENT_KEY,KEY,member_age\nh1,m1,7\nh2,m2,8\n".as_slice(),
        ),
    ])
}

pub fn nested_odk_import() -> BridgeImport {
    records::map(
        &nested_form(),
        RecordSource::OdkZip {
            name: "odk.zip".to_string(),
            bytes: nested_odk_zip(),
        },
    )
    .expect("nested odk zip maps")
}

pub fn nested_kobo_import() -> BridgeImport {
    let export = xlsx(&[
        ("census", sheet(&[&["_uuid", "_index"], &["u1", "1"]])),
        (
            "household",
            sheet(&[
                &["_parent_index", "_parent_table_name", "_index", "hhnum"],
                &["1", "census", "1", "1"],
                &["1", "census", "2", "2"],
            ]),
        ),
        (
            "member",
            sheet(&[
                &[
                    "_parent_index",
                    "_parent_table_name",
                    "_index",
                    "member_age",
                ],
                &["1", "household", "1", "7"],
                &["2", "household", "2", "8"],
            ]),
        ),
    ]);
    records::map(
        &nested_form(),
        RecordSource::KoboXlsx {
            name: "kobo.xlsx".to_string(),
            bytes: export,
        },
    )
    .expect("nested kobo xlsx maps")
}

pub fn dataset<'a>(import: &'a BridgeImport, name: &str) -> &'a Dataset {
    import
        .datasets
        .iter()
        .find(|d| d.id() == name)
        .unwrap_or_else(|| panic!("dataset {name} missing"))
}

pub fn column<'a>(dataset: &'a Dataset, name: &str) -> &'a ColumnData {
    &dataset
        .column(name)
        .unwrap_or_else(|_| panic!("column {name} missing"))
        .data
}

pub fn text_column(dataset: &Dataset, name: &str) -> Vec<Option<String>> {
    match column(dataset, name) {
        ColumnData::Text(values) => values.clone(),
        other => panic!("{name} is not text: {other:?}"),
    }
}

pub fn integer_column(dataset: &Dataset, name: &str) -> Vec<Option<i64>> {
    match column(dataset, name) {
        ColumnData::Integer(values) => values.clone(),
        other => panic!("{name} is not integer: {other:?}"),
    }
}

pub fn date_column(dataset: &Dataset, name: &str) -> Vec<Option<i32>> {
    match column(dataset, name) {
        ColumnData::Date(values) => values.clone(),
        other => panic!("{name} is not date: {other:?}"),
    }
}

pub fn datetime_column(dataset: &Dataset, name: &str) -> Vec<Option<i64>> {
    match column(dataset, name) {
        ColumnData::DateTime(values) => values.clone(),
        other => panic!("{name} is not datetime: {other:?}"),
    }
}

pub fn time_column(dataset: &Dataset, name: &str) -> Vec<Option<i32>> {
    match column(dataset, name) {
        ColumnData::Time(values) => values.clone(),
        other => panic!("{name} is not time: {other:?}"),
    }
}

pub fn assert_system_columns(dataset: &Dataset, headers: &[&str]) {
    for header in headers {
        let index = dataset
            .columns()
            .iter()
            .position(|column| column.name == *header)
            .unwrap_or_else(|| panic!("system column {header} missing"));
        assert_eq!(
            dataset.meta()[index].legacy_type.as_deref(),
            Some("system"),
            "system column {header} is not marked"
        );
    }
}

pub fn assert_not_unmapped(import: &BridgeImport, headers: &[&str]) {
    for header in headers {
        assert!(
            !import
                .report
                .entries
                .iter()
                .any(|entry| { entry.kind == ReportKind::UnmappedColumn && entry.item == *header }),
            "system column {header} is reported unmapped"
        );
    }
}
