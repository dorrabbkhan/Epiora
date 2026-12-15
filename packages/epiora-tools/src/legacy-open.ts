// Legacy `.prj`/`.mdb`/`.db` opening for the tool layer. The EPTB,
// mdb and sqlite decoding is the app's byte-for-byte implementation
// (`legacy-eptb.ts`/`mdb.ts`); this module resolves companions, maps
// the project and records every contributing file–dataset edge.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { dataFileChoice, pushFile, type DataFileChoice, type NamedBytes } from './legacy-eptb.ts';
import { databaseNamedByPrj } from './prj-companion.ts';
import { readAllowed } from './fileio.ts';
import type { ToolContext } from './define.ts';
import type { DatasetEntry, Session, SourceEdge } from './session.ts';
import { sha256Hex } from './canonical.ts';
import { snapshotColumns } from './snapshot.ts';
import { ToolError } from './errors.ts';

interface LegacyView { name: string; records: number; hash: string; key_column?: string }
interface LegacyDataset { name: string; records: number; hash: string }
interface LegacyProject {
  name: string; legacy_id: string; source_format: string;
  views: LegacyView[]; datasets: LegacyDataset[];
  links: { parent: string; child: string; child_key: string; parent_key: string; kind: 'relate'|'grid' }[];
  programs: { name: string; text: string; text_sha256: string }[];
  check_code: { view: string; blocks: number; text: string }[];
  report: { kind: string; item: string; reason: string }[];
}

export interface LegacyInputFile extends NamedBytes { size: number; sha256: string; resolved?: string }

const DATABASE = /\.(mdb|accdb|db)$/i;
function baseName(p: string): string { return p.split(/[\\/]/).pop() ?? p; }
function gridKeyColumn(fields: Array<{ name: string }>): string {
  const named = (wanted: string) => fields.find((f) => f.name.toLowerCase() === wanted.toLowerCase())?.name ?? null;
  return named('UniqueKey') ?? named('GlobalRecordId') ?? '';
}
function projectEntries(project: LegacyProject): Array<{ name:string; records:number; hash:string; keyColumn:string; snapshotIndex:number }> {
  return [
    ...project.views.map((v,i)=>({name:v.name,records:v.records,hash:v.hash,keyColumn:v.key_column??'',snapshotIndex:i})),
    ...project.datasets.map((d,j)=>({name:d.name,records:d.records,hash:d.hash,keyColumn:'',snapshotIndex:project.views.length+j})),
  ];
}
function edge(file: LegacyInputFile, datasetHash: string): SourceEdge {
  return { name: baseName(file.name), size: file.size, sha256: file.sha256, dataset_hash: datasetHash };
}
function sameFile(a: Omit<SourceEdge,'dataset_hash'>, b: Omit<SourceEdge,'dataset_hash'>): boolean {
  return a.name===b.name && a.size===b.size && a.sha256===b.sha256;
}
function pushEdge(edges: SourceEdge[], e: SourceEdge): void {
  if (!edges.some((x)=>sameFile(x,e)&&x.dataset_hash===e.dataset_hash)) edges.push(e);
}
function edgeOrder(input: LegacyInputFile, data: LegacyInputFile, hashes: string[]): SourceEdge[] {
  const out: SourceEdge[] = [];
  for (const h of hashes) pushEdge(out, edge(input,h));
  for (const h of hashes) pushEdge(out, edge(data,h));
  return out;
}

async function readCompanion(ctx: ToolContext, p: string): Promise<LegacyInputFile> {
  const f = await readAllowed(ctx.access,p);
  return { name:f.name, bytes:f.bytes, size:f.size, sha256:f.sha256, resolved:f.resolved };
}

type DataFileResolution =
  | { kind: 'file'; file: NamedBytes }
  | { kind: 'choices'; files: NamedBytes[] }
  | { kind: 'unknown'; file: NamedBytes };

function preferredMatch(
  recognised: NamedBytes[],
  preferredSourceName: string | undefined,
): NamedBytes | undefined {
  if (preferredSourceName === undefined || preferredSourceName === '') return undefined;
  const wanted = baseName(preferredSourceName).toLowerCase();
  return recognised.find((file) => baseName(file.name).toLowerCase() === wanted);
}

function resolveChoice(
  choice: DataFileChoice,
  recognised: NamedBytes[],
  preferredSourceName?: string,
): DataFileResolution {
  if (choice.definitive || choice.databases.length <= 1) {
    return { kind: 'file', file: choice.file };
  }
  if (recognised.length === 1) return { kind: 'file', file: recognised[0]! };
  if (recognised.length > 1) {
    const preferred = preferredMatch(recognised, preferredSourceName);
    if (preferred !== undefined) return { kind: 'file', file: preferred };
    return { kind: 'choices', files: recognised };
  }
  return { kind: 'unknown', file: choice.file };
}

async function recognisedDataFiles(
  leg: any,
  candidates: NamedBytes[],
  codePage?: string,
): Promise<NamedBytes[]> {
  const recognised: NamedBytes[] = [];
  for (const file of candidates) {
    const probe = leg.legacyNew();
    try {
      await pushFile(leg, probe, file.name, file.bytes, codePage);
      leg.legacyDetect(probe);
      recognised.push(file);
    } catch {
      // Not a readable, recognised Epi Info project database.
    } finally {
      probe.free();
    }
  }
  return recognised;
}

/** The app's resolveDataFile rule ported 1:1: a non-definitive
 *  multi-database selection is layout-probed instead of silently
 *  falling back to the first database. */
async function resolveDataFile(
  leg: any,
  files: NamedBytes[],
  codePage?: string,
  preferredSourceName?: string,
): Promise<DataFileResolution> {
  const choice = dataFileChoice(files);
  if (choice.definitive || choice.databases.length <= 1) {
    return resolveChoice(choice, [], preferredSourceName);
  }
  const recognised = await recognisedDataFiles(leg, choice.databases, codePage);
  return resolveChoice(choice, recognised, preferredSourceName);
}

/** Read the database siblings a `.prj` can name. They stay inside the
 *  access policy; a symlinked sibling escaping the allowed root is not opened. */
async function legacyInputFiles(ctx: ToolContext, first: LegacyInputFile): Promise<LegacyInputFile[]> {
  if (!/\.prj$/i.test(first.name) || first.resolved===undefined) return [first];
  const dir = path.dirname(first.resolved);
  const names = await fs.readdir(dir);
  const selected = databaseNamedByPrj(first.name, first.bytes, names, dir);
  const out: LegacyInputFile[] = [first];
  for (const name of names.filter((n)=>DATABASE.test(n)).sort()) {
    try {
      out.push(await readCompanion(ctx,path.join(dir,name)));
    } catch (e) {
      if ((e as { code?: unknown })?.code !== 'path_not_allowed') throw e;
      if (!ctx.access.exactFileMode) throw e;
      if (selected === null || name.toLowerCase() === selected.toLowerCase()) throw e;
    }
  }
  return out;
}

/** Map already-supplied legacy files into dataset entries and ordered
 *  receipt-v5 source edges. Reproduce uses this path directly; normal
 *  `open_file` reaches it after companion discovery. */
export async function openLegacyFiles(
  ctx: ToolContext,
  files: LegacyInputFile[],
  session: Session,
): Promise<{ datasets: DatasetEntry[]; source: SourceEdge[]; importReport: Record<string, unknown> }> {
  const leg = ctx.engines.legacy;
  const resolution = await resolveDataFile(leg, files);
  if (resolution.kind === 'choices') {
    const names = resolution.files.map((file) => file.name).join(', ');
    throw new ToolError('legacy_database_ambiguous', `several recognised Epi Info project databases remain after layout resolution: ${names}`);
  }
  const chosen = resolution.file;
  const data = files.find((f)=>f.name===chosen.name && f.bytes===chosen.bytes) ?? files[0]!;
  const input = files.find((f)=>/\.prj$/i.test(f.name)) ?? files[0]!;
  const h = leg.legacyNew();
  try {
    const format = await pushFile(leg,h,data.name,data.bytes);
    let mapped: { project: LegacyProject; snapshots: Uint8Array[] };
    let plain = false;
    try {
      mapped = leg.legacyMap(h,data.name,format) as { project: LegacyProject; snapshots: Uint8Array[] };
    } catch (e) {
      if ((e as {code?:string}).code !== 'legacy_layout_unknown') throw e;
      const names = (leg.legacyTables(h) as string[]).filter((t)=>{ const x=t.toLowerCase(); return !x.startsWith('meta')&&!x.startsWith('sqlite_'); });
      const plainMapped = leg.legacyPlainTables(h,names) as { datasets:Array<{name:string;records:number;hash:string}>; snapshots:Uint8Array[] };
      mapped = { project:{name:data.name.replace(/\.[^.]+$/,''),legacy_id:'',source_format:'plain',views:[],datasets:plainMapped.datasets,links:[],programs:[],check_code:[],report:[]}, snapshots:plainMapped.snapshots };
      plain = true;
    }
    for (const program of mapped.project.programs) {
      if (typeof program.text === 'string') session.programs.set(program.name, program.text);
    }
    const entries = projectEntries(mapped.project);
    const hashes = entries.map((e)=>e.hash);
    const source = edgeOrder(input,data,hashes);
    const datasets: DatasetEntry[] = [];
    for (const entry of entries) {
      const snapshot = new Uint8Array(mapped.snapshots[entry.snapshotIndex]!);
      const own = edgeOrder(input,data,[entry.hash]);
      datasets.push(ctx.sessions.add(session,{
        name:entry.name,version:1,snapshot,sourceSnapshot:snapshot,rowCount:entry.records,
        contentHash:entry.hash,sourceHash:entry.hash,source:own,links:mapped.project.links,steps:[],
        asOf:new Date().toISOString(),viewSha256:'',recipeSha256:'',settings:{},
        keyColumn:entry.keyColumn||gridKeyColumn(snapshotColumns(snapshot)),
      }));
    }
    return { datasets, source, importReport:{
      kind:plain?'legacy_plain_tables':'legacy_project',project:mapped.project.name,source_format:mapped.project.source_format,
      report:mapped.project.report,programs:mapped.project.programs.length,
      check_code_blocks:mapped.project.check_code.reduce((n,c)=>n+c.blocks,0),
    }};
  } finally { h.free(); }
}

export async function openLegacyFile(
  ctx: ToolContext,
  first: NamedBytes & { resolved?: string },
  session: Session,
): Promise<{ datasets: DatasetEntry[]; source: SourceEdge[]; importReport: Record<string, unknown> }> {
  const bytes = first.bytes;
  const input: LegacyInputFile = { name:first.name, bytes, size:bytes.length, sha256:sha256Hex(bytes), ...(first.resolved!==undefined?{resolved:first.resolved}:{}) };
  return openLegacyFiles(ctx,await legacyInputFiles(ctx,input),session);
}
