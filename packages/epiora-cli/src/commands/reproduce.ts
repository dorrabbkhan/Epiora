import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ToolError } from '@epiora-placeholder/tools';
import type { Tool, ToolContext } from '@epiora-placeholder/tools';

function usage(message: string): never {
  throw Object.assign(new Error(message), { code: 'usage_error' });
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function receiptText(pathname: string): Promise<string> {
  try {
    return await fs.readFile(pathname, 'utf8');
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === 'ENOENT';
    throw new ToolError(missing ? 'file_not_found' : 'file_unreadable', `cannot read receipt ${pathname}`);
  }
}

function explicitFiles(value: unknown, base: string): Array<{ name: string; path: string }> {
  if (!Array.isArray(value)) usage('reproduce JSON must contain a files array or a receipt with a source array');
  const files = value.map((row) => {
    if (!object(row) || typeof row.name !== 'string' || typeof row.path !== 'string') usage('every reproduce files entry needs name and path strings');
    return { name: row.name, path: path.isAbsolute(row.path) ? row.path : path.resolve(base, row.path) };
  });
  if (files.length === 0) usage('reproduce files array is empty');
  return files;
}

function inferredFiles(receipt: Record<string, unknown>, base: string): Array<{ name: string; path: string }> {
  if (!Array.isArray(receipt.source)) usage('reproduce JSON must contain a files array when the receipt has no source array');
  const names = [...new Set(receipt.source.map((row) => object(row) && typeof row.name === 'string' ? row.name : '').filter((name) => name !== ''))];
  if (names.length === 0) usage('receipt source array names no files');
  return names.map((name) => ({ name, path: path.join(base, name) }));
}

export async function reproduceCommand(args: { receipt: string }, ctx: ToolContext, tools: Tool[]): Promise<unknown> {
  const text = await receiptText(args.receipt);
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    usage(`${args.receipt} is not JSON`);
  }
  if (!object(document) || !object(document.result) || !object(document.receipt)) {
    usage('reproduce JSON must contain the original result object and its receipt object');
  }
  const base = path.dirname(path.resolve(args.receipt));
  const files = document.files === undefined
    ? inferredFiles(document.receipt, base)
    : explicitFiles(document.files, base);
  const tool = tools.find((t) => t.name === 'reproduce');
  if (!tool) throw Object.assign(new Error('CLI tool surface does not expose reproduce'), { code: 'internal_error' });
  return tool.handler({ result: document.result, receipt: document.receipt, files }, ctx);
}
