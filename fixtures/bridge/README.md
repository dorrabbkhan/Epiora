# Bridge fixtures (v1.2 Task 16)

This directory is the fixture corpus for the read-only collection bridge. It contains only
synthetic form data, platform export files, redacted API recordings and data-free golden import
descriptions. It does **not** contain API tokens, passwords, live hostnames or owner/account names.

## Layout

```text
fixtures/bridge/
  kobo/epiora_bridge_kobo/
    kobo_v1.xlsx                 owner-created XLSForm, deployed version 1
    kobo_v2.xlsx                 owner-created XLSForm, deployed version 2
    export.xlsx                  Kobo synchronous XLSX export, all versions
    recorded/*.json              redacted Kobo API v2 responses
  odk/epiora_bridge_odk/
    odk_v1.xlsx                  owner-created XLSForm
    submissions.csv.zip          redacted ODK Central CSV ZIP export
    recorded/*.json              redacted ODK Central REST/OData responses
  redcap/<project>/
    dictionary.csv               pinned REDCapR data dictionary export
    data.csv                     pinned REDCapR raw data export
    arm.csv / event.csv          longitudinal metadata where present upstream
    project.xml                  validation-types-1 metadata where present upstream
    recorded/fetch.json          upstream URL, commit, size and SHA-256 manifest
  golden/*.json                  independent data-free golden import descriptions
```

The Kobo form has English and French labels, a `select_multiple` symptom field, a `members`
repeat group, and two deployed versions. Version 2 adds `distance_km` and the `rash` symptom
choice. The ODK form is the corresponding single-version ODK deployment. Both repeat groups
contain only synthetic ages, sexes and symptoms.

## Recording and redaction

`node scripts/bridge/record.mjs` captures the live Kobo/ODK fixtures and fetches the pinned
REDCap files. The recorder takes credentials only from environment variables (`KOBO_TOKEN`,
`ODK_EMAIL`, `ODK_PASSWORD` by default); they are never command-line values or fixture content.
It records request/response envelopes under `recorded/`, including binary response bodies as
base64 plus SHA-256 where useful for replay.

Redaction happens before a response is written:

- bearer tokens, API tokens, session tokens, CSRF tokens and passwords become `<redacted-secret>`;
- platform hostnames become `<redacted-host>`;
- account names, submitter names and device identifiers become `<redacted-person>`; unattributed
  email-shaped strings become `<redacted-email>`;
- the ODK ZIP export is decompressed, redacted inside its CSV members and deterministically rezipped;
- XLSX API payloads and the Kobo export are redacted inside their XML members and rezipped before writing;
- writes fail if a configured secret, hostname or collected personal identifier is present in the
  output (ZIP/XLSX members are checked after decompression).

ODK Central was a local self-hosted test server with a self-signed certificate. Capture used TLS
public-key pinning for that one host (`ODK_TLS_PIN`, curl `--pinnedpubkey`); no global TLS-disable
setting was used. The fixture files do not record the hostname.

## Regeneration

Recapture requires the owner-only server addresses and credentials (kept outside the repository). The
command shape is:

```sh
KOBO_TOKEN=<owner-only> ODK_EMAIL=<owner-only> ODK_PASSWORD=<owner-only> \
ODK_TLS_PIN='sha256//<base64-public-key-hash>' \
node scripts/bridge/record.mjs \
  --fixtures fixtures/bridge \
  --kobo-server https://<kobo-host> --kobo-asset <asset-uid> \
  --kobo-form-v1 /path/to/kobo_v1.xlsx --kobo-form-v2 /path/to/kobo_v2.xlsx \
  --odk-server https://<odk-host> --odk-project 1 --odk-form epiora_bridge_odk \
  --odk-form-file /path/to/odk_v1.xlsx
```

The REDCapR upstream commit defaults to the pin documented below and can be overridden only for a
deliberate re-pin with `--redcap-commit <sha>`. After any recapture, regenerate and check goldens with:

```sh
node scripts/bridge/golden.mjs --fixtures fixtures/bridge --out fixtures/bridge/golden
node scripts/bridge/golden.mjs --fixtures fixtures/bridge --out fixtures/bridge/golden --check
node --test scripts/bridge/golden.test.mjs
```

Committed goldens are nevertheless the `bridge-golden.yml` workflow output, not a hand-edited local
write.

## Kobo/ODK recorded content

The live Kobo export recorded on 2026-12-14 contains **9 root submissions**, not the 4+3 counts
in the initial task note: 6 rows carry deployed-version uid `vtBV2Gkhcymdkz9ZcHwyYf` (version 1)
and 3 rows carry `vGRTzx89gzwLSL4b7sqemj` (version 2). The household identifiers in the live
submission set are numeric strings, not the illustrative `H001…` values in the task note. The
fixture preserves every live submission row rather than deleting or editing submissions; only the
privacy redaction/recompression described above is applied. This ambiguity is called out for owner
review. The recorded Kobo API JSON pages use a page size of 2,
so pagination is exercised over five pages.

The ODK project contains 5 media-free submissions and 10 repeat rows. The recordings include the
session response (secret fields redacted), project/form metadata, form XLSX download, submission
list, three paginated OData root pages, the `members` child collection for each root submission,
and the redacted CSV ZIP export.

## REDCap source and licence

There is no REDCap API access in this task by owner decision. The REDCap leg is therefore
explicitly **“tested on export files”**. The files are unmodified upstream test-project exports
from [REDCapR](https://github.com/OuhscBbmc/REDCapR), directory
`inst/test-data/projects/`, pinned to commit
`79a1d793a5a10e49aa141999efe6ceaae4f70a19`.

| Project | File | SHA-256 | Bytes |
|---|---|---:|---:|
| `validation-types-1` | `dictionary.csv` | `72ed8d765a9386b837f716cf2aeea7100ecf395b57c40f7619df3aef824c4012` | 4,173 |
| `validation-types-1` | `data.csv` | `599a47b72521e52dfec451783867ada821eab1ef6663d6fd175ece48c4dcec5a` | 807 |
| `validation-types-1` | `project.xml` | `42ab31f84c351148e8afb7ed42ac1c719f86e034e5d3125494966e54c0ebd4cf` | 27,278 |
| `longitudinal` | `arm.csv` | `7e2aca65bbbbf6d9e95b9a08d13fcc66fdfd0e8582c1e595fd61ba2bc1ec4ff7` | 34 |
| `longitudinal` | `event.csv` | `5fed9b8bb36a64bc0988e971a7b122e3529ad97354ccc6dc068428a965832ce3` | 550 |
| `longitudinal` | `dictionary.csv` | `f95194ca2aff20a703fe25eece98dc5b815ac386d5c41087e2ffe50426e54f2c` | 9,726 |
| `longitudinal` | `data.csv` | `737db185589caeb604f76e90daefa5633667eff3602e63b01421d7ca5580a1f3` | 13,232 |
| `longitudinal-with-repeating-instrument` | `dictionary.csv` | `77fe947650e21bb2cdd35643ade62e3a5b93a55804a34042c4183934a138a718` | 917 |
| `longitudinal-with-repeating-instrument` | `data.csv` | `ba0f06ba80cd0e5cbb32c525914de736e703445b440699f6fc5a4f0b8163e87c` | 101,630 |

The layouts match REDCap's documented raw-export shape: the first column is the project's record
identifier, longitudinal exports add `redcap_event_name`, repeating exports add
`redcap_repeat_instrument` and `redcap_repeat_instance`, checkbox values use `field___code`
columns, and instrument completion columns are present. The files were not edited.

Unlike the live Kobo/ODK recordings, these public upstream files are verbatim test-data bytes: the
longitudinal project contains upstream test demographic strings (including name-, telephone- and
email-shaped values). They are not live-account data and are not redacted, because byte-for-byte
preservation is what makes the SHA-256 pin above meaningful.

The REDCapR authors license these files under MIT:

> MIT License  
> Copyright (c) 2021 REDCapR authors  
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software
> and associated documentation files (the "Software"), to deal in the Software without restriction,
> including without limitation the rights to use, copy, modify, merge, publish, distribute,
> sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
> BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### REDCap coverage gaps and interpretations

- No suitable public REDCapR project with a **repeating event** was found. Repeating-instrument
  coverage is present (`laboratory` and `medication` child datasets); repeating-event coverage is
  a known gap and is recorded in `docs/decisions.md`.
- The two-arm `longitudinal` project names its record identifier `study_id`, which is valid
  REDCap practice. Because it is the first/identifier field in the dictionary and export, the
  independent golden canonicalises it to the bridge key `record_id` while preserving
  `source: "study_id"` in the schema.
- `validation-types-1` contains one mostly empty synthetic record. Its dictionary still exercises
  the checkbox expansion and the `date_mdy` schema/validation mapping, but it provides almost no
  non-empty scalar date values.

## Independent goldens

`fixtures/bridge/golden/*.json` is generated by `scripts/bridge/golden.mjs`, which does not import
or execute `epiora-bridge`. It has a small dependency-free CSV/ZIP/XLSX reader and implements the
platform layouts directly. Each project file has:

- `key`, project-level `links`, a `report` with shape/rename/version/missing/coercion entries plus
  per-source-column accounting, pinned input-file SHA-256 values and deterministic dataset order;
- one entry per dataset with `schema`, `labels`, `label_translations`, `value_labels`,
  `value_label_translations`, dataset-relevant `links`, `row_count` and `content_hash`;
- no row-level response data. `content_hash` is the SHA-256 of canonical dataset bytes using the
  same dataset hash port as the legacy golden emitter, including label sets where the typed
  dataset carries them.

For multi-version Kobo rows, fields introduced only in version 2 (`distance_km` and the generated
`rash` yes/no choice fields) are missing on version-1 rows rather than false/zero. Version uid
mapping comes from the redacted asset recording's `deployed_versions` data. Kobo's per-choice
`field/choice` detail columns are consumed as boolean source columns where present; the original
space-separated field is also retained, and splitting that original is the fallback for exports
(such as this ODK ZIP) without detail columns.

REDCap checkbox columns are represented as the original combined field plus one boolean field per
choice; repeat groups and repeating instruments are linked child datasets; system columns remain
present and marked. The canonical record key (`_uuid`, `instanceID` or `record_id`) is an additional
normalised key column. When its raw source has a different name (as ODK's `meta-instanceID` does),
that raw source still remains as a marked system column, so one source column can legitimately have
both record-key and system-column accounting entries.

Generation is deterministic. `.github/workflows/bridge-golden.yml` verifies the committed files
byte-for-byte with `golden.mjs --check`, produces them afresh in the workflow checkout, runs the unit
checks, regenerates to a second directory and diffs it, and uploads the produced
`fixtures/bridge/golden/` tree as the `bridge-golden` artifact. Do not edit golden files by hand;
change the independent generator or inputs and regenerate through the workflow.
