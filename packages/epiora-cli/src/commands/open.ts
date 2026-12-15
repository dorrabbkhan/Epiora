import { promises as fs, realpathSync } from 'node:fs';
import path from 'node:path';
import type { Tool, ToolContext } from '@epiora-placeholder/tools';

const DATABASE = /\.(mdb|accdb|db)$/i;

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

function fileStem(p: string): string {
  const base = baseName(p);
  return base.replace(/\.[^.]+$/, '') || base;
}

function xmlUnescape(text: string): string {
  return text
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  const value = match?.[1] ?? match?.[2];
  return value === undefined ? null : xmlUnescape(value);
}

function projectName(text: string): string | null {
  const tag = text.match(/<Project\b[^>]*>/i)?.[0] ?? null;
  return tag === null ? null : attribute(tag, 'name');
}

function connectionString(text: string): string | null {
  const tag = text.match(/<Database\b[^>]*>/i)?.[0];
  return tag === undefined || tag === null ? null : attribute(tag, 'connectionString');
}

function normalizePath(p: string): string {
  const n = path.normalize(p);
  return process.platform === 'win32' ? n.replaceAll('/', '\\').toLowerCase() : n;
}

function samePath(a: string, b: string): boolean {
  return normalizePath(a) === normalizePath(b);
}

function canonicalDirectory(p: string): string {
  try {
    return realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

function connectionFileName(connection: string, directory: string): string | null {
  const match = /(?:^|;)\s*(?:data\s+source|filename)\s*=\s*(?:"([^";]*)"|'([^';]*)'|([^;]+))/i.exec(connection);
  const raw = (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
  if (raw === '') return null;
  const resolved = path.resolve(directory, raw.replaceAll('\\', '/'));
  if (!samePath(canonicalDirectory(path.dirname(resolved)), canonicalDirectory(directory))) return null;
  return path.basename(resolved).toLowerCase();
}

function epiInfoProject(text: string): boolean {
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  return trimmed.startsWith('<Project') || trimmed.startsWith('<?xml');
}

function databaseNamedByPrj(prjName: string, bytes: Uint8Array, siblings: string[], directory: string): string | null {
  const text = new TextDecoder().decode(bytes);
  if (!epiInfoProject(text)) return null;
  const databases = siblings.filter((name) => DATABASE.test(name));
  const names = [...new Set([fileStem(prjName), projectName(text)]
    .filter((name): name is string => name !== null && name !== '')
    .map((name) => name.toLowerCase()))];
  const stemMatches = [...new Set(databases.filter((name) => names.includes(fileStem(name).toLowerCase())))];
  if (stemMatches.length > 0) return stemMatches.length === 1 ? stemMatches[0]! : null;
  const connectionBase = connectionFileName(connectionString(text) ?? '', directory);
  if (connectionBase === null) return null;
  const connectionMatches = databases.filter((name) => name.toLowerCase() === connectionBase);
  return connectionMatches.length === 1 ? connectionMatches[0]! : null;
}

async function allowPrjCompanion(pathname: string, ctx: ToolContext): Promise<void> {
  if (!/\.prj$/i.test(pathname)) return;
  const resolved = await ctx.access.resolve(pathname);
  let bytes: Uint8Array;
  try {
    bytes = await fs.readFile(resolved);
  } catch {
    return;
  }
  const directory = path.dirname(resolved);
  let siblings: string[];
  try {
    siblings = await fs.readdir(directory);
  } catch {
    return;
  }
  const companion = databaseNamedByPrj(path.basename(resolved), bytes, siblings, directory);
  if (companion !== null) ctx.access.addRoot(path.join(directory, companion));
}

export async function openCommand(args: { path: string }, ctx: ToolContext, tools: Tool[]): Promise<unknown> {
  const tool = tools.find((t) => t.name === 'open_file');
  if (!tool) throw Object.assign(new Error('CLI tool surface does not expose open_file'), { code: 'internal_error' });
  await allowPrjCompanion(args.path, ctx);
  return tool.handler({ path: args.path }, ctx);
}
