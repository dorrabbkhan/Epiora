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
  "validation": "https://epiora.invalid/validation#statistic",
  "r_script": "optional when present",
  "notes": []
}
```

- `result` is the engine output byte-for-byte unchanged for computational tools. The tool layer never
  computes, rounds, reformats or suppresses a number.
- `explain` is plain-language text rendered only from engine-returned trace values.
- `receipt` is receipt v3 for calculator runs and receipt v5 for dataset results from file sources.
- `validation` is the URL of the statistic's row on the validation page.
- `r_script` is present only when a verified R script exists for the result; `random_numbers` does not have
  one.
- `notes` are engine-computed assumption notes. They never alter or hide a result.

`receipt` and `validation` remain required keys but are `null` for non-computational or composite answers
where no single engine receipt exists (`open_file`, dataset metadata, `write_dataset`, `export_r`, the outer
`run_commands` answer). This is the proposed resolution of the spec's uniform-envelope wording: the keys are
uniform, while a metadata response never fabricates a receipt. `run_commands` nests the full envelope of each
analysis command under its own result item, so multi-command programs keep the receipt of each result.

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
v5's `SourceFile`: file name (not directory), byte size, file SHA-256 and imported dataset content hash.

## Hosted exposure

The `expose` arrays are:

- `["local","cli","hosted"]`: `list_calculators`, `describe_calculator`, `run_calculator`,
  `which_calculator`.
- `["local","cli"]`: every dataset, file, command, export and reproduction tool.

The hosted endpoint serves calculator tools only. Calling any other tool there is `tool_not_hosted`. It is
stateless and stores/logs no request body, IP address or user agent; its only record is one count keyed by
UTC date, tool name and outcome (`ok`, `engine_error`, `invalid_input`, `rate_limited`).

## Row-level output rule — owner decision requested

H6 refuses row-level output unless the server starts with `--allow-rows`; no number is altered or suppressed.
For v1.2 the proposed classification is:

1. `LIST` output inside `run_commands` is always row-level. Without `--allow-rows` that command's item is
   marked `rows_not_allowed` and the rest of the program's results are still returned.
2. `write_dataset` is not row-level *output*: it writes a user-named file. It is governed by the file-access
   rule, not by `--allow-rows`.
3. A FREQ or TABLES result table is row-level when both of these are true:
   - it has **at least 10 non-empty categories/cells**; and
   - **more than 80%** of those non-empty categories/cells have count exactly 1.

   “Non-empty” means the count is greater than zero, so structural zero cells do not dilute the share. Evaluate
   each variable's table separately; for stratified output evaluate each stratum table separately. If any table
   crosses the rule, the whole structured `freq` or `tables` call is refused with `rows_not_allowed` unless
   `--allow-rows` is set. A `FREQ` or `TABLES` command sent through `run_commands` is classified by the same
   rule: that command's item is marked `rows_not_allowed` (like `LIST`) and the rest of the program's results
   are still returned.

The numbers are **not implemented defaults**. They are the recommendation for the owner's pick at this review.
Useful alternatives are: stricter (`5` and `50%`), the recommendation (`10` and `80%`), or looser (`20` and
`90%`). MEANS, REGRESS and LOGISTIC remain summary outputs under the task's stated scope; model coefficients
and grouped summaries are never suppressed or altered.

Open owner question, with no default and no recommendation: MEANS with a grouping variable (structured
`means` or MEANS in `run_commands`) where most groups have n = 1 exposes per-record values (min/max/mean of
one record); should the same share rule apply to its groups?

## Errors

Tool errors are stable machine-readable codes before engine errors:

| Code | Meaning |
|---|---|
| `path_not_allowed` | Path escapes every `--allow` folder and MCP root after realpath resolution. |
| `session_unknown` | The session handle is absent, expired or belongs to another server process. |
| `receipt_mismatch` | `reproduce` cannot reproduce the source hash, dataset hash, recipe, result or seal. |
| `tool_not_hosted` | A local/CLI-only tool was invoked on the hosted endpoint. |
| `rows_not_allowed` | LIST, or a structured/`run_commands` FREQ/TABLES result classified as row-level while `--allow-rows` is off. |

Only these five codes may appear under `errors.tool`; every engine, import, language or calculator code is
classified under `errors.engine` instead.

Engine, import and language errors pass through with their stable `code()`; messages are diagnostic only.
Current families include `unknown_variable`, `ambiguous_levels`, `empty_dataset`, `invalid_column`,
`type_mismatch`, `invalid_options`, `not_numeric_variable`, `too_many_groups`, `snapshot_decode`,
`calc_unknown`, `calc_input_missing`, `calc_input_out_of_range`, `explain_unknown`, `export_not_available`,
`invalid_time`, `label_set_missing`; v1.2 adds `model_rank_deficient` (a note), `model_separation`,
`model_not_converged`, `model_too_few_cases`, `model_unsupported_option`; import/open adds `empty_file`,
`no_columns`, `encoding_invalid`, `ragged_row`, `too_many_columns`, `too_many_rows`, `unknown_column`,
`sheet_not_found`, `spreadsheet`, `invalid_settings`, `duplicate_key`, `missing_key`, `invalid_key_type`,
`legacy_batch_invalid`, `legacy_layout_unknown`, `legacy_view_broken`; programs/expressions add
`pgm_syntax`, `expr_type`, `unknown_function`, `unsupported_function`, `merge_key_type`, `relate_no_link`,
`recipe_replay_mismatch`, `pgm_runpgm_cycle`; bridge import adds `xlsform_invalid`,
`redcap_dictionary_invalid`, `bridge_auth`, `bridge_not_found`, `bridge_rate_limited`, `bridge_network`.

## Receipt v5

Dataset results from file sources use receipt v5: the dataset-backed v1/v2/v4 receipt fields with
`receipt_version: 5` and a top-level `source` array. Each entry is:

```json
{"name":"oswego.csv","size":1234,"sha256":"<64 lowercase hex>","dataset_hash":"<64 lowercase hex>"}
```

Canonical JSON is the same writer as receipts v1–v4 (byte-order keys, no whitespace). `receipt_sha256` is the
SHA-256 of that canonical document with `receipt_sha256` omitted, so it covers every `source` entry. v1–v4
remain byte-for-byte unchanged. `reproduce` takes the original envelope's required `result`, the receipt and
explicit `{name,path}` pairs because the receipt intentionally stores file names, not directories. The
comparison is exact equality of the re-run engine `result` with the supplied one (no tolerance; native/wasm
parity has none). Any difference — source sha256, dataset_hash, recipe replay, result, or seal — returns
`receipt_mismatch` naming which check failed.

## Open schema sections

Every remaining `"additionalProperties": true` is intentional and confined to these places:

- `open_file.json` — `definitions.result.properties.import_report`: the report spans tabular imports,
  legacy projects and bridge exports; no single engine ts-rs type covers that composite union yet.
- `regress.json` — `definitions.result`: linear-regression results are delivered by Tasks 4–6, so no engine
  ts-rs result type exists yet.
- `logistic.json` — `definitions.result`: logistic-regression results are delivered by Tasks 4–6, so no
  engine ts-rs result type exists yet.
- `run_calculator.json` — `definitions.input.properties.inputs`: the object keys are calculator-specific;
  no single engine ts-rs type covers every calculator's input tree.
- `run_calculator.json` — `definitions.result`: each calculator emits a different result tree; no single
  engine ts-rs type covers the union.
- `run_commands.json` — `definitions.result.properties.results.items.properties.output.properties.result`:
  the nested result depends on the command; no engine ts-rs union covers analysis, cleaning, LIST and future
  regression outputs.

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
| `open_file` | local, cli | `path`; optional form/dictionary paths and import settings | `session_id`, dataset summaries, `source`, import report; never rows | tool: `tool_not_hosted`, `path_not_allowed`; engine: `empty_file`, `no_columns`, `encoding_invalid`, `ragged_row`, `too_many_columns`, `too_many_rows`, `unknown_column`, `sheet_not_found`, `spreadsheet`, `invalid_settings`, `duplicate_key`, `missing_key`, `invalid_key_type`, `legacy_batch_invalid`, `legacy_layout_unknown`, `legacy_view_broken`, `xlsform_invalid`, `redcap_dictionary_invalid` |
| `list_datasets` | local, cli | `session_id` | dataset summaries | tool: `tool_not_hosted`, `session_unknown`; engine: — |
| `describe_dataset` | local, cli | `session_id`, `dataset_id` | fields/types/labels/value labels/links, row count, hash; never rows | tool: `tool_not_hosted`, `session_unknown`; engine: `invalid_options` |
| `run_commands` | local, cli | `session_id`, `dataset_id`, command text | per-command status/output/error, unsupported list, working-view stamp | tool: `tool_not_hosted`, `session_unknown`, `rows_not_allowed`; engine: `pgm_syntax`, `expr_type`, `unknown_variable`, `unknown_function`, `unsupported_function`, `merge_key_type`, `relate_no_link`, `recipe_replay_mismatch`, `pgm_runpgm_cycle`, `ambiguous_levels`, `type_mismatch`, `invalid_options`, `not_numeric_variable`, `too_many_groups`, `model_rank_deficient`, `model_separation`, `model_not_converged`, `model_too_few_cases`, `model_unsupported_option` |
| `freq` | local, cli | session/dataset plus FREQ options | engine `FreqResult`, v5 receipt | tool: `tool_not_hosted`, `session_unknown`, `rows_not_allowed`; engine: `unknown_variable` |
| `tables` | local, cli | session/dataset plus TABLES options | engine `TablesResult`, v5 receipt | tool: `tool_not_hosted`, `session_unknown`, `rows_not_allowed`; engine: `unknown_variable`, `ambiguous_levels`, `type_mismatch`, `invalid_options` |
| `means` | local, cli | session/dataset plus MEANS options | engine `MeansResult`, v5 receipt | tool: `tool_not_hosted`, `session_unknown`; engine: `unknown_variable`, `not_numeric_variable`, `too_many_groups` |
| `regress` | local, cli | session/dataset, `dependent`, structured recursive `terms`, optional `weight`, `intercept`, `conf` | engine regression result, v5 receipt | tool: `tool_not_hosted`, `session_unknown`; engine: `unknown_variable`, `model_rank_deficient`, `model_too_few_cases`, `model_unsupported_option` |
| `logistic` | local, cli | as REGRESS, without `weight` | engine logistic result, v5 receipt | tool: `tool_not_hosted`, `session_unknown`; engine: `unknown_variable`, `model_separation`, `model_not_converged`, `model_too_few_cases`, `model_unsupported_option` |
| `write_dataset` | local, cli | session/dataset and destination `path` | path, byte count, written-file hash; never rows | tool: `tool_not_hosted`, `session_unknown`, `path_not_allowed`; engine: — |
| `export_r` | local, cli | `receipt`; session/dataset for dataset receipts | `r_script` | tool: `tool_not_hosted`, `session_unknown`; engine: `export_not_available`, `invalid_options` |
| `reproduce` | local, cli | top-level `result` copied from the original envelope, v5 `receipt`, and `{name,path}` files | `status:"match"`, checked source entries and seal; the re-run engine `result` must equal the supplied one exactly (no tolerance; native/wasm parity has none), and any source sha256, dataset_hash, recipe-replay, result or seal difference is `receipt_mismatch` naming the failed check | tool: `tool_not_hosted`, `path_not_allowed`, `receipt_mismatch`; engine: `invalid_options` |

Regression terms are structured data rather than command strings: `{ "type":"variable", "name":"AGE" }`,
`{ "type":"level", "variable":"SEX", "level":{"type":"text","value":"Male"} }`, or
`{ "type":"interaction", "terms":[<term>, <term>, …] }`. `conf` is a fraction (`0.95`), matching the v1.2
fixture contract, not a percentage.
