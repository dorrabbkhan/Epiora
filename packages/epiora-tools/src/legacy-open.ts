// Legacy `.prj`/`.mdb`/`.db` opening for the tool layer. The EPTB,
// mdb and sqlite decoding is the app's byte-for-byte implementation
// (`legacy-eptb.ts`/`mdb.ts`); this module only resolves companions,
// maps the project and moves the resulting snapshots into memory.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataFileChoice, pushFile, type NamedBytes } from './legacy-eptb.ts';
import { readAllowed } from './fileio.ts';
import type { ToolContext } from './define.ts';
import type { DatasetEntry, Session, SourceEdge } from './session.ts';
import { sha256Hex } from './canonical.ts';
import { snapshotColumns } from './snapshot.ts';

interface LegacyView {
  name: string;
  records: number;
  hash: string;
  key_column?: string;
}
interface LegacyDataset {
  name: string;
  records: number;
  hash: string;
}
interface LegacyProject {
  name: string;
  legacy_id: string;
  source_format: string;
  views: LegacyView[];
  datasets: LegacyDataset[];
  links: { parent: string; child: string; child_key: string; parent_key: string; kind: 'relate' | 'grid' }[];
  programs: { name: string; text: string; text_sha256: string }[];
  check_code: { view: string; blocks: number; text: string }[];
  report: { kind: string; item: string; reason: string }[];
}

const DATABASE = /\.(mdb|accdb|db)$/i;

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

async function readCompanion(ctx: ToolContext, p: string): Promise<NamedBytes> {
  const f = await readAllowed(ctx.access, p);
  return { name: f.name, bytes: f.bytes };
}

/** The project database a `.prj` names, chosen by the same stem,
 *  project-name and connection-string rules as the app. Companion
 *  reads stay inside the access policy: a symlinked sibling escaping
 *  the allowed root is not opened. */
async function legacyInputFiles(ctx: ToolContext, first: NamedBytes, firstPath: string): Promise<NamedBytes[]> {
  if (!/\.prj$/i.test(first.name)) return [first];
  const dir = path.dirname(firstPath);
  const names = await fs.readdir(dir);
  const out: NamedBytes[] = [first];
  for (const name of names.filter((n) => DATABASE.test(n)).sort()) {
    out.push(await readCompanion(ctx, path.join(dir, name)));
  }
  return out;
}

function gridKeyColumn(fields: Array<{ name: string }>): string {
  const named = (wanted: string) => fields.find((f) => f.name.toLowerCase() === wanted.toLowerCase())?.name ?? null;
  return named('UniqueKey') ?? named('GlobalRecordId') ?? '';
}

function projectEntries(project: LegacyProject): Array<{ name: string; records: number; hash: string; keyColumn: string; snapshotIndex: number }> {
  return [
    ...project.views.map((v, i) => ({
      name: v.name,
      records: v.records,
      hash: v.hash,
      keyColumn: v.key_column ?? '',
      snapshotIndex: i,
    })),
    ...project.datasets.map((d, j) => ({
      name: d.name,
      records: d.records,
      hash: d.hash,
      keyColumn: '',
      snapshotIndex: project.views.length + j,
    })),
  ];
}

function addDatasets(
  ctx: ToolContext,
  session: Session,
  entries: Array<{ name: string; records: number; hash: string; keyColumn: string; snapshotIndex: number }>,
  snapshots: Uint8Array[],
  edgeFor: (hash: string) => SourceEdge,
  links: unknown[],
): DatasetEntry[] {
  const out: DatasetEntry[] = [];
  for (const entry of entries) {
    const snapshot = new Uint8Array(snapshots[entry.snapshotIndex]!);
    out.push(ctx.sessions.add(session, {
      name: entry.name,
      version: 1,
      snapshot,
      sourceSnapshot: snapshot,
      rowCount: entry.records,
      contentHash: entry.hash,
      sourceHash: entry.hash,
      source: [edgeFor(entry.hash)],
      links,
      steps: [],
      asOf: new Date().toISOString(),
      viewSha256: '',
      recipeSha256: '',
      settings: {},
      keyColumn: entry.keyColumn || gridKeyColumn(snapshotColumns(snapshot)),
    }));
  }
  return out;
}

export async function openLegacyFile(
  ctx: ToolContext,
  first: NamedBytes & { resolved?: string },
  session: Session,
): Promise<{ datasets: DatasetEntry[]; source: SourceEdge[]; importReport: Record<string, unknown> }> {
  const files = first.resolved === undefined ? [first] : await legacyInputFiles(ctx, first, first.resolved);
  const choice = dataFileChoice(files);
  const data = choice.file;
  const leg = ctx.engines.legacy;
  const h = leg.legacyNew();
  try {
    const format = await pushFile(leg, h, data.name, data.bytes);
    let mapped: { project: LegacyProject; snapshots: Uint8Array[] };
    let plain = false;
    try {
      mapped = leg.legacyMap(h, data.name, format) as { project: LegacyProject; snapshots: Uint8Array[] };
    } catch (e) {
      if ((e as { code?: string }).code !== 'legacy_layout_unknown') throw e;
      const names = (leg.legacyTables(h) as string[]).filter((t) => {
        const lower = t.toLowerCase();
        return !lower.startsWith('meta') && !lower.startsWith('sqlite_');
      });
      const plainMapped = leg.legacyPlainTables(h, names) as {
        datasets: Array<{ name: string; records: number; hash: string }>;
        snapshots: Uint8Array[];
      };
      mapped = {
        project: {
          name: data.name.replace(/\.[^.]+$/, ''),
          legacy_id: '',
          source_format: 'plain',
          views: [],
          datasets: plainMapped.datasets,
          links: [],
          programs: [],
          check_code: [],
          report: [],
        },
        snapshots: plainMapped.snapshots,
      };
      plain = true;
    }
    const size = data.bytes.length;
    const fileSha = sha256Hex(data.bytes);
    const edgeFor = (hash: string): SourceEdge => ({ name: baseName(data.name), size, sha256: fileSha, dataset_hash: hash });
    const entries = projectEntries(mapped.project);
    const datasets = addDatasets(ctx, session, entries, mapped.snapshots, edgeFor, mapped.project.links);
    return {
      datasets,
      source: datasets.map((d) => edgeFor(d.contentHash)),
      importReport: {
        kind: plain ? 'legacy_plain_tables' : 'legacy_project',
        project: mapped.project.name,
        source_format: mapped.project.source_format,
        report: mapped.project.report,
        programs: mapped.project.programs.length,
        check_code_blocks: mapped.project.check_code.reduce((n, c) => n + c.blocks, 0),
      },
    };
  } finally {
    h.free();
  }
}
