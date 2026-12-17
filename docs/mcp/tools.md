# Epiora MCP tool surface (v1.2 Task 10, owner-review proposal)

This document and `packages/epiora-tools/schemas/*.json` are the proposed public tool contract of spec §4.2.
The owner reviews it before Task 11 implements it. Every description tells the model the same rule: **when
answering, quote numbers only from the envelope's `result` field**. Explain text may describe those numbers,
but it is never a second source of numbers.

## Schema files and conventions

There is one draft-07 JSON Schema per tool. The file itself validates the tool's input through
`allOf: [{ "$ref": "#/definitions/input" }]`. `definitions.output` is the complete output envelope;
`definitions.result` is the tool-specific payload inside that envelope. Because the plan's fixed validation
command runs strict `ajv-cli` without a flag for extension keywords, expose flags and error metadata are in
the standard `$comment` keyword as a JSON string:

```json
{"expose":["local","cli"],"output":"#/definitions/output","errors":{"tool":["tool_not_hosted","session_unknown"],"engine":[]}}
```

`errors.tool` contains only tool-layer codes; `errors.engine` is an explicit array of stable engine, import,
language or calculator pass-through codes, empty when the tool names none.

Draft-07 is a schema-language choice only; it is the newest draft the fixed `npx ajv-cli compile -s …`
command accepts without extra flags. No npm dependency is added by this task.

## Envelope

Every tool returns the same top-level shape:

```json
{
  "result": {},
  "explain": "",
  "receipt": {},
  "validation": {
    "freq.categories[].count": "https://epiora.invalid/validation#freq.categories%5B%5D.count",
    "freq.total": "https://epiora.invalid/validation#freq.total"
  },
  "r_script": "optional when present",
  "notes": []
}
```

- `result` is the engine output byte-for-byte unchanged for computational tools. The tool layer never
  computes, rounds, reformats or suppresses a number.
- `explain` is plain-language text rendered only from engine-returned trace values.
- `receipt` is receipt v3 for calculator runs and receipt v5 for dataset results from file sources.
- `validation` is a map keyed by every validation-registry statistic id the response emits — exactly the
  `statistic` strings in the receipt's `validation` entries. Each value is that row's absolute validation-page
  URL: the release's configured validation-page origin, `/validation#`, then the statistic id encoded with
  JavaScript `encodeURIComponent` (so `[]` becomes `%5B%5D`). `https://epiora.invalid` in the example is a
  documentation placeholder, not an emitted origin; Task 1/D1 names the release origin. Object key order is
  not meaningful. The map is `{}` when a receipt-backed computational response emits no registry statistics.
- `r_script` is present only when a verified R script exists for the result; `random_numbers` does not have
  one.
- `notes` are engine-computed assumption notes. They never alter or hide a result.

`receipt` and `validation` remain required keys but are JSON `null` — never omitted and never permissively
populated — for non-computational or composite answers where no single engine receipt exists: the calculator
metadata/guide tools (`list_calculators`, `describe_calculator`, `which_calculator`), `open_file`, dataset
metadata (`list_datasets`, `describe_dataset`), `write_dataset`, `export_r` and the outer `run_commands`
answer. This is the owner-confirmed resolution of the spec's uniform-envelope wording: the keys are uniform,
while a metadata response never fabricates a receipt or validation row. `run_commands` nests the full envelope
of each analysis command under its own result item, so multi-command programs keep the receipt and validation
map of each result. A procedure item also carries the planner's boolean `may_differ`: it is true when an
earlier unsupported data-changing command means the result may differ from Epi Info. Within each per-command item the status determines the shape exactly: `ok` requires
`output` and forbids `error`; `engine_error` requires `error` and forbids `output`; `unsupported` has neither
(the top-level `unsupported` list carries its details); `rows_not_allowed` requires `error` whose `code` is
`rows_not_allowed` and forbids `output`. A nested `output.receipt` is the closed receipt v5 shape for a
dataset-analysis result and `null` for a command with no computational receipt; it is never any other object.
`reproduce` is receipt-backed verification rather than a metadata answer: its validation map is derived from
the receipt it verified and is `{}` if that receipt has no validation entries.

## Sessions, files and access

`open_file` creates an opaque in-memory `session_id`; nothing is persisted. It returns one or more opaque
`dataset_id` values. Epi Info projects and bridge exports can contain several datasets, so all dataset tools
take both ids. A server restart invalidates them (`session_unknown`). `write_dataset` is the only write and
writes only a CSV to the path named in its input.

Over MCP, file access is limited to folders passed at server start with repeated `--allow <dir>` and folders
in client-declared MCP roots. Paths are compared after resolving `.`/`..`, symlinks and platform junctions.
With no allowed folder and no root, file tools refuse every path with `path_not_allowed` and the message says
how to allow a folder. The CLI treats paths on its command line as the allowed set. Source files are opened
read-only. Neither the local server nor the CLI makes a network call after install.

`open_file` accepts `path` plus optional `form_path` (Kobo/ODK XLSForm) or `dictionary_path` (REDCap data
dictionary), and optional CSV/Excel import settings. It returns `source` entries shaped exactly like receipt
v5's `SourceFile`: file name (not directory), byte size, file SHA-256 and imported dataset content hash. As
defined under Receipt v5, these are file–dataset edges, so one physical file may appear once per dataset it
contributes to.

## Hosted exposure

The `expose` arrays are:

- `["local","cli","hosted"]`: `list_calculators`, `describe_calculator`, `run_calculator`,
  `which_calculator`.
- `["local","cli"]`: every dataset, file, command, export and reproduction tool.

The hosted endpoint serves calculator tools only. Calling any other tool there is `tool_not_hosted`. It is
stateless and stores/logs no request body, IP address or user agent; its only record is one count keyed by
UTC date, tool name and outcome (`ok`, `engine_error`, `invalid_input`, `rate_limited`).

## Row-level output rule — owner decision, 2026-12-07, option A

H6 refuses row-level output unless the server starts with `--allow-rows`; no number is altered or suppressed.
The normative v1.2 classification is:

1. `LIST` output inside `run_commands` is always row-level. Without `--allow-rows` that command's item is
   marked `rows_not_allowed` and the rest of the program's results are still returned.
2. `write_dataset` is not row-level *output*: it writes a user-named file. It is governed by the file-access
   rule, not by `--allow-rows`.
3. A FREQ or TABLES result table is row-level when both of these are true:
   - it has **at least 10 non-empty cells**; and
   - **more than 80%** of those non-empty cells are **singletons**.

   For FREQ, a cell is one category count in one frequency table. For TABLES, a cell is one count in one
   cross-tabulation, excluding marginal totals. “Non-empty” means count greater than zero, so structural zero cells do not dilute the
   share; “singleton” means count exactly 1. Evaluate each FREQ variable's table separately and, for
   stratified output, evaluate each stratum table separately. If any table crosses the rule, the whole
   structured `freq` or `tables` call is refused with `rows_not_allowed` unless `--allow-rows` is set. A
   `FREQ` or `TABLES` command sent through `run_commands` is classified by the same rule: that command's item
   is marked `rows_not_allowed` (like `LIST`) and the rest of the program's results are still returned.

MEANS, REGRESS and LOGISTIC are summary outputs under this rule; grouped means and model coefficients are
never suppressed or altered.

## Errors

Tool errors are stable machine-readable codes before engine errors:

| Code | Meaning | Tools that can emit it |
|---|---|---|
| `path_not_allowed` | Path escapes every `--allow` folder and MCP root after realpath resolution. | `open_file`, `write_dataset`, `reproduce` |
| `session_unknown` | The session handle is absent, expired or belongs to another server process. | Every tool taking `session_id` |
| `receipt_mismatch` | `reproduce` cannot reproduce the source hash, dataset hash, recipe, result or seal. | `reproduce` |
| `tool_not_hosted` | A local/CLI-only tool was invoked on the hosted endpoint. | Every local/CLI-only tool |
| `rows_not_allowed` | LIST, or a structured/`run_commands` FREQ/TABLES result classified as row-level while `--allow-rows` is off. | `run_commands`, `freq`, `tables` |
| `file_not_found` | An input file path exists in the allowed area but no file is there. For `open_file` this covers `path`, `form_path` and `dictionary_path`; for `reproduce`, an entry of `files`. | `open_file`, `reproduce` |
| `file_unreadable` | An allowed input path exists but cannot be opened or read as a file (permissions, a directory, or an I/O failure). Content-level format failures keep their import/legacy/mdb codes. | `open_file`, `reproduce` |
| `legacy_database_ambiguous` | A multi-database legacy project still has more than one recognised database after layout resolution; the message names the candidates. | `open_file`, `reproduce` |
| `file_unwritable` | The allowed CSV output path cannot be created, opened or written — including a missing parent, a permission failure, an existing directory or an I/O failure. | `write_dataset` |

Access-policy resolution happens before filesystem classification: a path outside the allowed set is always
`path_not_allowed`, whether or not it exists. Only these nine codes may appear under `errors.tool`; every
engine, import, language or calculator code is classified under `errors.engine` instead.

Engine, import and language errors pass through with their stable `code()`; messages are diagnostic only.
Current families include `unknown_variable`, `ambiguous_levels`, `empty_dataset`, `invalid_column`,
`type_mismatch`, `invalid_options`, `not_numeric_variable`, `too_many_groups`, `snapshot_decode`,
`calc_unknown`, `calc_input_missing`, `calc_input_out_of_range`, `explain_unknown`, `export_not_available`,
`invalid_time`, `label_set_missing`; v1.2 adds `model_rank_deficient` (a note), `model_separation`,
`model_not_converged`, `model_too_few_cases`, `model_unsupported_option`; import/open adds `empty_file`,
`no_columns`, `encoding_invalid`, `ragged_row`, `too_many_columns`, `too_many_rows`, `unknown_column`,
`sheet_not_found`, `spreadsheet`, `invalid_settings`; legacy projects add `legacy_batch_invalid`,
`legacy_layout_unknown`, `legacy_view_broken`, `legacy_no_table`; programs/expressions add `pgm_syntax`,
`expr_type`, `unknown_function`, `unsupported_function`, `merge_key_type`, `relate_no_link`,
`recipe_replay_mismatch`, `pgm_runpgm_cycle`; bridge export-file import adds `xlsform_invalid` and
`redcap_dictionary_invalid`.

`open_file`'s pass-through inventory is explicit in its schema. Direct CSV/Excel import can emit the import
codes listed there. Dataset construction can pass through `empty_dataset`, `invalid_column`, `invalid_time`,
`invalid_options` and `label_set_missing`. Legacy project reads can pass through the four `legacy_*` codes
and the eight stable `mdb_*` reader codes (`mdb_corrupt`, `mdb_truncated`, `mdb_password_protected`,
`mdb_unsupported_version`, `mdb_no_table`, `mdb_code_page_unsupported`, `mdb_encode`, `mdb_tables_json`).
`duplicate_key`, `missing_key` and `invalid_key_type` are re-import-diff errors only; no v1.2 tool performs a
re-import diff, so no schema lists them. `bridge_auth`, `bridge_not_found`, `bridge_rate_limited` and
`bridge_network` belong to live bridge pulls, while `open_file` reads only local export files and makes no
network call, so they cannot escape any v1.2 tool. The wasm-only `mdb_no_handle`/generic mdb fallback is an
internal handle or defensive failure, never a pass-through code the tool contract exposes.

## Receipt v5

Dataset results from file sources use receipt v5: the dataset-backed v1/v2/v4 receipt fields with
`receipt_version: 5` and a top-level `source` array. Each entry is:

```json
{"name":"oswego.csv","size":1234,"sha256":"<64 lowercase hex>","dataset_hash":"<64 lowercase hex>"}
```

`source` is a deterministic file–dataset edge list, not a unique-file list. One edge means “these file bytes
contributed to the imported dataset whose content hash is `dataset_hash`.” Consequently:

- a single CSV/Excel export normally has one edge;
- a project or export that yields several datasets repeats the same file identity (`name`, `size`, `sha256`)
  once per dataset it contributes to, with a different `dataset_hash` on each edge;
- a metadata-only companion XLSForm or REDCap dictionary has no synthetic or null hash: it carries the content
  hash of every dataset whose import it shaped, repeating the edge when it shapes several datasets;
- exact duplicate edges are emitted once.

`open_file` orders edges by file role in input order (`path`, `form_path`, `dictionary_path`, then any
project-discovered database files in the deterministic order the legacy importer first reads them) and, within
one file, in `result.datasets` order. A v5 receipt keeps the edges for every imported source dataset used to
materialize the analysed input — including linked source datasets a working-view recipe reads — in that same
order. For an unmodified one-dataset input every edge normally carries the same hash as `receipt.dataset`.
When a working view exists, the edges instead name the imported source dataset hash(es); the main source hash
is also `receipt.working_view.source.sha256`, while `receipt.dataset.sha256` remains the materialized view
hash.

Canonical JSON is the same writer as receipts v1–v4 (byte-order keys, no whitespace). `receipt_sha256` is the
SHA-256 of that canonical document with `receipt_sha256` omitted, so it covers every source edge. v1–v4
remain byte-for-byte unchanged. `reproduce` takes the original envelope's required `result`, the receipt and
explicit `{name,path}` files because the receipt intentionally stores file names, not directories. It pairs a
supplied file with source edges by exact `name`, `size` and `sha256`; edges sharing that triple share one
physical file, and duplicate base names are therefore not ambiguous. Input order is not the pairing rule and a
companion edge has no separate user-supplied role: the importer re-runs deterministically, and a wrong data /
form / dictionary interpretation is caught because the content hash covers the labels and metadata it changes
(if two interpretations produce the same dataset hash, they are equivalent for reproduction). After re-import,
each distinct `dataset_hash` must match an imported dataset content hash before the working-view recipe is
replayed. The comparison is exact equality of the re-run engine `result` with the supplied one (no tolerance;
native/wasm parity has none). Any difference or unmatched edge/file — source sha256, dataset_hash, recipe
replay, result, or seal — returns `receipt_mismatch` naming which check failed.

## Open schema sections

Every remaining `"additionalProperties": true` is intentional and confined to these places:

- `open_file.json` — `definitions.result.properties.import_report`: the report spans tabular imports,
  legacy projects and bridge exports; no single engine ts-rs type covers that composite union yet.
- `regress.json` — `definitions.result`: the owner-approved v1.2 public schema deliberately leaves the term-keyed
  linear-regression tree open; Tasks 4–6 delivery does not alter that reviewed surface.
- `logistic.json` — `definitions.result`: the owner-approved v1.2 public schema deliberately leaves the term-keyed
  logistic-regression tree open; Tasks 4–6 delivery does not alter that reviewed surface.
- `run_calculator.json` — `definitions.input.properties.inputs`: the object keys are calculator-specific;
  no single engine ts-rs type covers every calculator's input tree.
- `run_calculator.json` — `definitions.result`: each calculator emits a different result tree; no single
  engine ts-rs type covers the union.
- `run_commands.json` — `definitions.result.properties.results.items.properties.output.properties.result`:
  the nested result depends on the command; no engine ts-rs union covers analysis, cleaning, LIST and future
  regression outputs.
- `reproduce.json` — `definitions.input.properties.result`: this is the original tool result being verified;
  it intentionally accepts the same open result shapes as the computational tools (draft-07 object schemas are
  open unless closed, so no extension keyword is used there).

No other schema object may use `"additionalProperties": true`.

## Tool reference

In the Tool errors column, `tool:` and `engine:` name exactly the arrays in each schema `$comment`; `—` is an
empty array.

| Tool/schema | Expose | Input essentials | Output `result` essentials | Tool errors |
|---|---|---|---|---|
| `list_calculators` (`list_calculators.json`) | local, cli, hosted | optional `keyword`, `family` | matching `{id,family,title,summary?}` rows | tool: —; engine: — |
| `describe_calculator` | local, cli, hosted | `id` | inputs, one-of groups, outputs, assumptions, methods, references | tool: —; engine: `calc_unknown` |
| `run_calculator` | local, cli, hosted | `id`, calculator-specific `inputs` object | engine calculator tree, v3 receipt in envelope | tool: —; engine: `calc_unknown`, `calc_input_missing`, `calc_input_out_of_range` |
| `which_calculator` | local, cli, hosted | ordered answer letters `answers` | next structured question or calculator recommendation | tool: —; engine: `invalid_options` |
| `open_file` | local, cli | `path`; optional form/dictionary paths and import settings | `session_id`, dataset summaries, `source`, import report; never rows | tool: `tool_not_hosted`, `path_not_allowed`, `file_not_found`, `file_unreadable`, `legacy_database_ambiguous`; engine: `empty_file`, `no_columns`, `encoding_invalid`, `ragged_row`, `too_many_columns`, `too_many_rows`, `unknown_column`, `sheet_not_found`, `spreadsheet`, `invalid_settings`, `empty_dataset`, `invalid_column`, `invalid_time`, `invalid_options`, `label_set_missing`, `legacy_batch_invalid`, `legacy_layout_unknown`, `legacy_view_broken`, `legacy_no_table`, `mdb_corrupt`, `mdb_truncated`, `mdb_password_protected`, `mdb_unsupported_version`, `mdb_no_table`, `mdb_code_page_unsupported`, `mdb_encode`, `mdb_tables_json`, `xlsform_invalid`, `redcap_dictionary_invalid` |
| `list_datasets` | local, cli | `session_id` | dataset summaries | tool: `tool_not_hosted`, `session_unknown`; engine: — |
| `describe_dataset` | local, cli | `session_id`, `dataset_id` | fields/types/labels/value labels/links, row count, hash; never rows | tool: `tool_not_hosted`, `session_unknown`; engine: `invalid_options` |
| `run_commands` | local, cli | `session_id`, `dataset_id`, command text | per-command status/output/error, unsupported list, working-view stamp | tool: `tool_not_hosted`, `session_unknown`, `rows_not_allowed`; engine: `pgm_syntax`, `expr_type`, `unknown_variable`, `unknown_function`, `unsupported_function`, `merge_key_type`, `relate_no_link`, `recipe_replay_mismatch`, `pgm_runpgm_cycle`, `ambiguous_levels`, `type_mismatch`, `invalid_options`, `not_numeric_variable`, `too_many_groups`, `model_rank_deficient`, `model_separation`, `model_not_converged`, `model_too_few_cases`, `model_unsupported_option` |
| `freq` | local, cli | session/dataset plus FREQ options | engine `FreqResult`, v5 receipt | tool: `tool_not_hosted`, `session_unknown`, `rows_not_allowed`; engine: `unknown_variable` |
| `tables` | local, cli | session/dataset plus TABLES options | engine `TablesResult`, v5 receipt | tool: `tool_not_hosted`, `session_unknown`, `rows_not_allowed`; engine: `unknown_variable`, `ambiguous_levels`, `type_mismatch`, `invalid_options` |
| `means` | local, cli | session/dataset plus MEANS options | engine `MeansResult`, v5 receipt | tool: `tool_not_hosted`, `session_unknown`; engine: `unknown_variable`, `not_numeric_variable`, `too_many_groups` |
| `regress` | local, cli | session/dataset, `dependent`, structured recursive `terms`, optional `weight`, `intercept`, `conf` | engine regression result, v5 receipt | tool: `tool_not_hosted`, `session_unknown`; engine: `unknown_variable`, `model_rank_deficient`, `model_too_few_cases`, `model_unsupported_option` |
| `logistic` | local, cli | as REGRESS, without `weight` | engine logistic result, v5 receipt | tool: `tool_not_hosted`, `session_unknown`; engine: `unknown_variable`, `model_separation`, `model_not_converged`, `model_too_few_cases`, `model_unsupported_option` |
| `write_dataset` | local, cli | session/dataset and destination `path` | path, byte count, written-file hash; never rows | tool: `tool_not_hosted`, `session_unknown`, `path_not_allowed`, `file_unwritable`; engine: — |
| `export_r` | local, cli | `receipt`; session/dataset for dataset receipts | `r_script` | tool: `tool_not_hosted`, `session_unknown`; engine: `export_not_available`, `invalid_options` |
| `reproduce` | local, cli | top-level `result` copied from the original envelope, v5 `receipt`, and `{name,path}` files | `status:"match"`, checked source entries and seal; the re-run engine `result` must equal the supplied one exactly (no tolerance; native/wasm parity has none), and any source sha256, dataset_hash, recipe-replay, result or seal difference is `receipt_mismatch` naming the failed check | tool: `tool_not_hosted`, `path_not_allowed`, `file_not_found`, `file_unreadable`, `legacy_database_ambiguous`, `receipt_mismatch`; engine: `invalid_options` |

Regression terms are structured data rather than command strings: `{ "type":"variable", "name":"AGE" }`,
`{ "type":"level", "variable":"SEX", "level":{"type":"text","value":"Male"} }`, or
`{ "type":"interaction", "terms":[<term>, <term>, …] }`. `conf` is a fraction (`0.95`), matching the v1.2
fixture contract, not a percentage.
