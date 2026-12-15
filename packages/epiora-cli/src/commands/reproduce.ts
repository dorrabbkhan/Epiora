import { promises as fs, realpathSync } from 'node:fs';
import path from 'node:path';
import { ToolError } from '@epiora-placeholder/tools';
import type { Tool, ToolContext } from '@epiora-placeholder/tools';

function usage(message: string): never {
  throw Object.assign(new Error(message), { code: 'usage_error' });
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function receiptText(pathname: string, ctx: ToolContext): Promise<{ text: string; resolved: string }> {
  const resolved = await ctx.access.resolve(pathname);
  try {
    return { text: await fs.readFile(resolved, 'utf8'), resolved };
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === 'ENOENT';
    throw new ToolError(missing ? 'file_not_found' : 'file_unreadable', `cannot read receipt ${pathname}`);
  }
}

function normalizePath(p: string): string {
  const n = path.normalize(p);
  return process.platform === 'win32' ? n.replaceAll('/', '\\').toLowerCase() : n;
}

function samePath(a: string, b: string): boolean {
  return normalizePath(a) === normalizePath(b);
}

function canonicalCandidate(p: string): string {
  try {
    return realpathSync.native(p);
  } catch {
    try {
      return path.join(realpathSync.native(path.dirname(p)), path.basename(p));
    } catch {
      return path.resolve(p);
    }
  }
}

function outsideReceiptFolder(p: string): never {
  throw new ToolError('path_not_allowed', `reproduce source ${p} is outside the receipt folder`);
}

function receiptSideName(name: string): boolean {
  return name !== ''
    && name !== '.'
    && name !== '..'
    && !(name.includes('/') || name.includes('\\'))
    && !path.isAbsolute(name)
    && !path.win32.isAbsolute(name)
    && !/^[A-Za-z]:/.test(name);
}

function explicitFiles(value: unknown, base: string): Array<{ name: string; path: string }> {
  if (!Array.isArray(value)) usage('reproduce JSON must contain a files array or a receipt with a source array');
  const files = value.map((row) => {
    if (!object(row) || typeof row.name !== 'string' || typeof row.path !== 'string') usage('every reproduce files entry needs name and path strings');
    const resolved = path.resolve(base, row.path);
    if (!samePath(path.dirname(canonicalCandidate(resolved)), base)) outsideReceiptFolder(row.path);
    return { name: row.name, path: resolved };
  });
  if (files.length === 0) usage('reproduce files array is empty');
  return files;
}

function inferredFiles(receipt: Record<string, unknown>, base: string): Array<{ name: string; path: string }> {
  if (!Array.isArray(receipt.source)) usage('reproduce JSON must contain a files array when the receipt has no source array');
  const names = [...new Set(receipt.source.map((row) => object(row) && typeof row.name === 'string' ? row.name : '').filter((name) => name !== ''))];
  if (names.length === 0) usage('receipt source array names no files');
  return names.map((name) => {
    if (!receiptSideName(name)) outsideReceiptFolder(name);
    return { name, path: path.join(base, name) };
  });
}

export async function reproduceCommand(args: { receipt: string }, ctx: ToolContext, tools: Tool[]): Promise<unknown> {
  const receiptFile = await receiptText(args.receipt, ctx);
  let document: unknown;
  try {
    document = JSON.parse(receiptFile.text);
  } catch {
    usage(`${args.receipt} is not JSON`);
  }
  if (!object(document) || !object(document.result) || !object(document.receipt)) {
    usage('reproduce JSON must contain the original result object and its receipt object');
  }
  const base = path.dirname(receiptFile.resolved);
  const files = document.files === undefined
    ? inferredFiles(document.receipt, base)
    : explicitFiles(document.files, base);
  for (const file of files) ctx.access.addRoot(file.path);
  const tool = tools.find((t) => t.name === 'reproduce');
  if (!tool) throw Object.assign(new Error('CLI tool surface does not expose reproduce'), { code: 'internal_error' });
  return tool.handler({ result: document.result, receipt: document.receipt, files }, ctx);
}
