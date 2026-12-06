use epiora_bridge::{records, redcap_dict, RecordSource, ReportKind};

mod bridge_testkit;
use bridge_testkit::*;

#[test]
fn group_prefixed_export_headers_map_to_fields() {
    let form = group_form();
    let age = form.datasets[0]
        .fields
        .iter()
        .find(|field| field.name == "age")
        .expect("age field");
    assert_eq!(age.group_path, vec!["grp".to_string()]);
    for (kobo, key, header) in [(true, "_uuid", "grp/age"), (false, "instanceID", "grp-age")] {
        let csv = format!("{key},{header}\nu1,42\n").into_bytes();
        let source = if kobo {
            RecordSource::KoboCsv {
                name: "kobo.csv".to_string(),
                bytes: csv,
            }
        } else {
            RecordSource::OdkCsv {
                name: "odk.csv".to_string(),
                bytes: csv,
            }
        };
        let import = records::map(&group_form(), source).expect("group export maps");
        let root = dataset(&import, "main");
        assert_eq!(integer_column(root, "age"), vec![Some(42)]);
        let index = root
            .columns()
            .iter()
            .position(|column| column.name == "age")
            .expect("age column");
        assert_eq!(root.meta()[index].prompt.as_deref(), Some("Age"));
        assert_not_unmapped(&import, &[header]);
    }
}

#[test]
fn odk_zip_repeat_file_named_form_dash_repeat_is_child() {
    let import = nested_odk_import();
    let household = dataset(&import, "household");
    assert_eq!(integer_column(household, "hhnum"), vec![Some(1), Some(2)]);
    let link = import
        .links
        .iter()
        .find(|link| link.child == "household")
        .expect("household link");
    assert_eq!(link.parent, "census");
}

#[test]
fn nested_repeat_links_to_immediate_parent() {
    let odk = nested_odk_import();
    let link = odk
        .links
        .iter()
        .find(|link| link.child == "member")
        .expect("odk member link");
    assert_eq!(link.parent, "household");
    assert_eq!(link.parent_key, vec!["KEY".to_string()]);
    assert_eq!(link.child_key, vec!["PARENT_KEY".to_string()]);
    assert_eq!(
        text_column(dataset(&odk, "member"), "instanceID"),
        vec![Some("u1".to_string()), Some("u1".to_string())]
    );

    let kobo = nested_kobo_import();
    let link = kobo
        .links
        .iter()
        .find(|link| link.child == "member")
        .expect("kobo member link");
    assert_eq!(link.parent, "household");
    assert_eq!(link.parent_key, vec!["_index".to_string()]);
    assert_eq!(link.child_key, vec!["_parent_index".to_string()]);
    assert_eq!(
        text_column(dataset(&kobo, "member"), "_uuid"),
        vec![Some("u1".to_string()), Some("u1".to_string())]
    );
}

#[test]
fn system_columns_kept_and_marked() {
    let kobo_headers = [
        "_id",
        "_uuid",
        "_submission_time",
        "_submitted_by",
        "_validation_status",
        "_status",
        "_index",
        "_parent_index",
        "_parent_table_name",
        "__version__",
        "rootUuid",
        "meta/rootUuid",
        "meta/instanceID",
    ];
    let kobo_csv = concat!(
        "_id,_uuid,_submission_time,_submitted_by,_validation_status,_status,_index,",
        "_parent_index,_parent_table_name,__version__,rootUuid,meta/rootUuid,meta/instanceID,age\n",
        "1,u1,2024-01-02T03:04:05,bob,Approved,submitted,1,,,v1,ru1,ru1,uuid:u1,42\n"
    );
    let kobo = records::map(
        &simple_form(),
        RecordSource::KoboCsv {
            name: "kobo.csv".to_string(),
            bytes: kobo_csv.as_bytes().to_vec(),
        },
    )
    .expect("kobo system export maps");
    assert_system_columns(dataset(&kobo, "main"), &kobo_headers);
    assert_not_unmapped(&kobo, &kobo_headers);

    let odk_headers = [
        "SubmissionDate",
        "SubmitterID",
        "SubmitterName",
        "instanceID",
        "meta-instanceID",
        "KEY",
        "PARENT_KEY",
        "ReviewState",
        "AttachmentsPresent",
        "AttachmentsExpected",
        "Status",
        "DeviceID",
        "Edits",
        "FormVersion",
        "start",
        "end",
        "today",
    ];
    let odk_csv = concat!(
        "instanceID,meta-instanceID,SubmissionDate,SubmitterID,SubmitterName,KEY,PARENT_KEY,",
        "ReviewState,AttachmentsPresent,AttachmentsExpected,Status,DeviceID,Edits,FormVersion,",
        "start,end,today,age\n",
        "uuid:u1,uuid:u1,2024-01-02 03:04:05,7,Ada,uuid:u1,,approved,0,0,approved,phone,0,v1,",
        "2024-01-02T01:02:03,2024-01-02T03:04:05,2024-01-02,42\n"
    );
    let odk = records::map(
        &simple_form(),
        RecordSource::OdkCsv {
            name: "odk.csv".to_string(),
            bytes: odk_csv.as_bytes().to_vec(),
        },
    )
    .expect("odk system export maps");
    assert_system_columns(dataset(&odk, "main"), &odk_headers);
    assert_not_unmapped(&odk, &odk_headers);
    let odk_root = dataset(&odk, "main");
    assert_eq!(
        datetime_column(odk_root, "start"),
        vec![Some(1_704_157_323)]
    );
    assert_eq!(datetime_column(odk_root, "end"), vec![Some(1_704_164_645)]);
    assert_eq!(
        datetime_column(odk_root, "today"),
        vec![Some(1_704_153_600)]
    );

    let redcap_headers = [
        "redcap_event_name",
        "redcap_repeat_instrument",
        "redcap_repeat_instance",
        "redcap_data_access_group",
        "redcap_survey_identifier",
        "demographics_complete",
        "demographics_timestamp",
        "medications_complete",
        "medications_timestamp",
    ];
    let redcap_csv = concat!(
        "record_id,redcap_event_name,redcap_repeat_instrument,redcap_repeat_instance,",
        "redcap_data_access_group,redcap_survey_identifier,demographics_complete,",
        "demographics_timestamp,medications_complete,medications_timestamp,med_name\n",
        "1,baseline_arm_1,,,dag1,survey1,2,2024-01-02 03:04:05,1,2024-01-03 04:05:06,aspirin\n"
    );
    let form = redcap_dict::parse(include_bytes!("data/redcap_dictionary.csv"))
        .expect("redcap dictionary parses");
    let redcap = records::map(
        &form,
        RecordSource::RedcapRawCsv {
            name: "redcap.csv".to_string(),
            bytes: redcap_csv.as_bytes().to_vec(),
        },
    )
    .expect("redcap system export maps");
    assert_system_columns(dataset(&redcap, "redcap"), &redcap_headers);
    assert_not_unmapped(&redcap, &redcap_headers);
}

#[test]
fn redcap_raw_ymd_dates_parse_for_mdy_field() {
    let form = redcap_dict::parse(include_bytes!("data/redcap_dictionary.csv"))
        .expect("redcap dictionary parses");
    let import = records::map(
        &form,
        RecordSource::RedcapRawCsv {
            name: "raw.csv".to_string(),
            bytes: b"record_id,visit_date\n1,2024-03-07\n2,03/07/2024\n3,13/45/2024\n".to_vec(),
        },
    )
    .expect("redcap raw dates map");
    let root = dataset(&import, "redcap");
    assert_eq!(
        date_column(root, "visit_date"),
        vec![Some(19_789), Some(19_789), None]
    );
    assert!(import.report.entries.iter().any(|entry| {
        entry.kind == ReportKind::CoercedValues
            && entry.item == "visit_date"
            && entry.message.starts_with('1')
    }));
}
