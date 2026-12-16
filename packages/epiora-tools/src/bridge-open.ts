// Collection-bridge export opening for the MCP/tool layer (v1.2 Task
// 17a). Bytes are read inside the access policy, mapped entirely in
// memory, and exposed as session snapshots plus receipt-v5 source edges;
// row data never enters the tool result.

import path from 'node:path';
import { readAllowed } from './fileio.ts';
import type { ToolContext } from './define.ts';
import type { DatasetEntry, Session, SourceEdge } from './session.ts';

export interface NamedBytes {
  name: string;
  bytes: Uint8Array;
  size: number;
  sha256: string;
  resolved: string;
}

interface Choice {
  code: string;
  label: string;
}

interface FormField {
  name: string;
  kind: string;
  choices?: Choice[];
}

export interface FormSpec {
  datasets: Array<{ name: string; fields: FormField[] }>;
}

interface BridgeLink {
  parent: string;
  child: string;
  parent_key: string[];
  child_key: string[];
  kind: string;
}

interface MappedDataset {
  name: string;
  rows: number;
  schema: unknown;
  content_hash: string;
  snapshot: number[] | Uint8Array;
}

export interface MappedBridge {
  datasets: MappedDataset[];
  links: BridgeLink[];
  key: { record: string; event: string | null; instance: string | null };
  report: Record<string, unknown>;
}

export interface BridgeWasm {
  parseXlsform(bytes: Uint8Array): FormSpec;
  parseRedcapDictionary(bytes: Uint8Array): FormSpec;
  mapRecords(
    form: FormSpec,
    source: { kind: string; name: string; bytes: number[] },
  ): MappedBridge;
}

function invalidExport(message: string): Error {
  return Object.assign(new Error(message), { code: 'invalid_settings' });
}

function exportKind(platform: string, name: string): string {
  const extension = path.extname(name).slice(1).toLowerCase();
  if (platform === 'redcap') {
    if (extension !== 'csv') throw invalidExport('a REDCap bridge export must be a raw CSV file');
    return 'redcap_raw_csv';
  }
  if (!['csv', 'xlsx', 'zip'].includes(extension)) {
    throw invalidExport('a Kobo/ODK bridge export must be XLSX, CSV or ZIP');
  }
  return `${platform}_${extension}`;
}

function reportWithValueLabels(
  form: FormSpec,
  report: Record<string, unknown>,
): Record<string, unknown> {
  const valueLabels: Record<string, Record<string, Record<string, string>>> = {};
  for (const dataset of form.datasets) {
    const fields: Record<string, Record<string, string>> = {};
    for (const field of dataset.fields) {
      if (
        (field.kind === 'select_one' || field.kind === 'select_multiple_original') &&
        Array.isArray(field.choices) &&
        field.choices.length > 0
      ) {
        fields[field.name] = Object.fromEntries(
          field.choices.map((choice) => [choice.code, choice.label]),
        );
      }
    }
    if (Object.keys(fields).length > 0) valueLabels[dataset.name] = fields;
  }
  return { ...report, value_labels: valueLabels };
}

function mapWithPlatform(
  bridge: BridgeWasm,
  platform: string,
  form: FormSpec,
  data: NamedBytes,
): MappedBridge {
  return bridge.mapRecords(form, {
    kind: exportKind(platform, data.name),
    name: data.name,
    bytes: Array.from(data.bytes),
  }) as MappedBridge;
}

function mapXlsPlatforms(
  bridge: BridgeWasm,
  form: FormSpec,
  data: NamedBytes,
): { platform: string; mapped: MappedBridge } {
  let firstError: unknown;
  for (const platform of ['kobo', 'odk']) {
    try {
      return { platform, mapped: mapWithPlatform(bridge, platform, form, data) };
    } catch (error) {
      firstError ??= error;
    }
  }
  throw firstError;
}

function mapBridge(
  bridge: BridgeWasm,
  companionKind: 'form' | 'dictionary',
  companion: NamedBytes,
  data: NamedBytes,
): { platform: string; form: FormSpec; mapped: MappedBridge } {
  if (companionKind === 'dictionary') {
    const form = bridge.parseRedcapDictionary(companion.bytes) as FormSpec;
    return { platform: 'redcap', form, mapped: mapWithPlatform(bridge, 'redcap', form, data) };
  }

  const form = bridge.parseXlsform(companion.bytes) as FormSpec;
  return { form, ...mapXlsPlatforms(bridge, form, data) };
}

/** Re-runs bridge mapping when reproduce knows only the two physical
 *  files and their receipt order. The companion parser is inferred
 *  deterministically: XLSForm first; when XLSForm parsing rejects the
 *  bytes, the companion is parsed as a REDCap dictionary. Platform
 *  inference is the same strict Kobo/ODK sequence open_file uses. */
export function inferMapBridge(
  bridge: BridgeWasm,
  data: NamedBytes,
  companion: NamedBytes,
): { platform: string; form: FormSpec; mapped: MappedBridge } {
  let xlsParseError: unknown;
  let xlsForm: FormSpec | undefined;
  try {
    xlsForm = bridge.parseXlsform(companion.bytes) as FormSpec;
  } catch (error) {
    xlsParseError = error;
  }
  if (xlsForm !== undefined) {
    return { form: xlsForm, ...mapXlsPlatforms(bridge, xlsForm, data) };
  }
  let dictionary: FormSpec;
  try {
    dictionary = bridge.parseRedcapDictionary(companion.bytes) as FormSpec;
  } catch {
    throw xlsParseError;
  }
  return {
    platform: 'redcap',
    form: dictionary,
    mapped: mapWithPlatform(bridge, 'redcap', dictionary, data),
  };
}

export function scalarLinks(links: BridgeLink[]): Array<Record<string, unknown>> {
  return links
    .filter((link) => link.parent_key.length === 1 && link.child_key.length === 1)
    .map((link) => ({
      parent: link.parent,
      child: link.child,
      parent_key: link.parent_key[0],
      child_key: link.child_key[0],
      kind: 'grid',
    }));
}

/** Opens `data` as a collection-bridge export when the caller supplied
 *  `form_path` or `dictionary_path`; returns null for ordinary files so
 *  open_file can fall through to the CSV/Excel importer. */
export async function openBridgeFile(
  ctx: ToolContext,
  input: { form_path?: string; dictionary_path?: string },
  data: NamedBytes,
  session: Session,
): Promise<{
  datasets: DatasetEntry[];
  source: SourceEdge[];
  importReport: Record<string, unknown>;
} | null> {
  if (input.form_path !== undefined && input.dictionary_path !== undefined) {
    throw invalidExport('form_path and dictionary_path are alternatives, not companions');
  }
  const companionKind = input.form_path !== undefined ? 'form' : input.dictionary_path !== undefined ? 'dictionary' : null;
  if (companionKind === null) return null;
  const companion = await readAllowed(
    ctx.access,
    companionKind === 'form' ? input.form_path! : input.dictionary_path!,
  );
  const bridge = ctx.engines.bridge as BridgeWasm;
  const { platform, form, mapped } = mapBridge(bridge, companionKind, companion, data);
  const report = reportWithValueLabels(form, mapped.report);
  const links = scalarLinks(mapped.links);
  const source: SourceEdge[] = [];
  const pushEdge = (edge: SourceEdge) => {
    if (
      !source.some(
        (existing) =>
          existing.name === edge.name &&
          existing.size === edge.size &&
          existing.sha256 === edge.sha256 &&
          existing.dataset_hash === edge.dataset_hash,
      )
    ) {
      source.push(edge);
    }
  };
  for (const dataset of mapped.datasets) {
    pushEdge({ name: data.name, size: data.size, sha256: data.sha256, dataset_hash: dataset.content_hash });
  }
  for (const dataset of mapped.datasets) {
    pushEdge({
      name: companion.name,
      size: companion.size,
      sha256: companion.sha256,
      dataset_hash: dataset.content_hash,
    });
  }

  const root = mapped.datasets[0]?.name;
  const datasets: DatasetEntry[] = [];
  for (const dataset of mapped.datasets) {
    const snapshot = new Uint8Array(dataset.snapshot);
    const own = source.filter((edge) => edge.dataset_hash === dataset.content_hash);
    const base = {
      name: dataset.name,
      version: 1,
      snapshot,
      sourceSnapshot: snapshot,
      rowCount: dataset.rows,
      contentHash: dataset.content_hash,
      sourceHash: dataset.content_hash,
      source: own,
      links,
      steps: [],
      asOf: new Date().toISOString(),
      viewSha256: '',
      recipeSha256: '',
      settings: {
        bridge: {
          platform,
          key: mapped.key,
          links: mapped.links,
          formName: companion.name,
          exportName: data.name,
        },
      },
    };
    const keyed =
      dataset.name === root && mapped.key.event === null && mapped.key.instance === null
        ? { ...base, keyColumn: mapped.key.record }
        : base;
    datasets.push(ctx.sessions.add(session, keyed));
  }

  return {
    datasets,
    source,
    importReport: {
      kind: 'bridge_import',
      platform,
      form: companion.name,
      export: data.name,
      key: mapped.key,
      links: mapped.links,
      report,
    },
  };
}
