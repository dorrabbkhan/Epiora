#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { AccessPolicy, engines, SessionStore, toolsFor } from '@epiora-placeholder/tools';
import type { ToolContext } from '@epiora-placeholder/tools';
import { calcCommand } from './commands/calc.ts';
import { runCommand } from './commands/run.ts';
import { openCommand } from './commands/open.ts';
import { reproduceCommand } from './commands/reproduce.ts';
import { mcpCommand } from './commands/mcp.ts';
import { renderTextEnvelope } from './text.ts';

const USAGE = `usage: epiora <command> [options]

Commands:
  epiora calc <id> --in k=v ... [--format json|text] [--allow-rows]
  epiora run <file.pgm> --data <file> [--format json|text] [--allow-rows]
  epiora open <file> [--format json|text] [--allow-rows]
  epiora reproduce <receipt.json> [--format json|text] [--allow-rows]
  epiora mcp [--allow <dir> ...] [--allow-rows]
`;

interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const consoleIO: CliIO = {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
};

function usageError(message: string): Error {
  return Object.assign(new Error(message), { code: 'usage_error' });
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown })?.code;
  return typeof code === 'string' ? code : 'internal_error';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function exitCode(code: string): number {
  if (code === 'usage_error') return 2;
  if (code === 'receipt_mismatch') return 3;
  if (code === 'path_not_allowed') return 4;
  return 1;
}

function parsedCommand(args: string[], options: ParseArgsOptionsConfig): ReturnType<typeof parseArgs> {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (e) {
    throw usageError(errorMessage(e));
  }
}

function onePositional(parsed: ReturnType<typeof parseArgs>, what: string): string {
  if (parsed.positionals.length !== 1) throw usageError(`expected exactly one ${what}`);
  return parsed.positionals[0]!;
}

function formatOf(values: Record<string, unknown>): 'json' | 'text' {
  const format = values.format ?? 'json';
  if (format !== 'json' && format !== 'text') throw usageError('--format must be json or text');
  return format;
}

function scalar(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function calculatorInputs(values: Record<string, unknown>): Record<string, unknown> {
  const pairs = (values.in ?? []) as string[];
  const inputs: Record<string, unknown> = {};
  for (const pair of pairs) {
    const equals = pair.indexOf('=');
    if (equals <= 0) throw usageError(`--in must be k=v, got ${pair}`);
    const key = pair.slice(0, equals);
    if (key in inputs) throw usageError(`duplicate --in ${key}`);
    inputs[key] = scalar(pair.slice(equals + 1));
  }
  return inputs;
}

function allowRoots(paths: string[]): string[] {
  return paths.map((p) => path.resolve(p));
}

export function cliContext(paths: string[], allowRows: boolean): ToolContext {
  return {
    engines: engines(),
    sessions: new SessionStore(),
    access: new AccessPolicy(allowRoots(paths), true, true),
    allowRows,
  };
}

function nestedFailure(envelope: unknown): { code: string; message: string } | null {
  const rows = (envelope as { result?: { results?: unknown } })?.result?.results;
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    if ((row as { status?: unknown })?.status !== 'engine_error' && (row as { status?: unknown })?.status !== 'rows_not_allowed') continue;
    const error = (row as { error?: { code?: unknown; message?: unknown } }).error;
    if (error && typeof error.code === 'string') return { code: error.code, message: typeof error.message === 'string' ? error.message : error.code };
  }
  return null;
}

function writeEnvelope(envelope: unknown, format: 'json' | 'text', io: CliIO): number {
  io.stdout(format === 'text' ? renderTextEnvelope(envelope) : `${JSON.stringify(envelope, null, 2)}\n`);
  const nested = nestedFailure(envelope);
  if (nested) {
    io.stderr(`${nested.code}: ${nested.message}\n`);
    return exitCode(nested.code);
  }
  return 0;
}

export async function main(argv = process.argv.slice(2), io: CliIO = consoleIO): Promise<number> {
  try {
    if (argv.length === 0) throw usageError('missing command');
    const [command, ...rest] = argv;
    const tools = toolsFor('cli');
    let envelope: unknown;
    let format: 'json' | 'text' = 'json';

    if (command === 'calc') {
      const parsed = parsedCommand(rest, {
        in: { type: 'string', multiple: true },
        format: { type: 'string' },
        'allow-rows': { type: 'boolean' },
      });
      const id = onePositional(parsed, 'calculator id');
      format = formatOf(parsed.values);
      const ctx = cliContext([], parsed.values['allow-rows'] === true);
      envelope = await calcCommand({ id, inputs: calculatorInputs(parsed.values) }, ctx, tools);
    } else if (command === 'run') {
      const parsed = parsedCommand(rest, {
        data: { type: 'string' },
        format: { type: 'string' },
        'allow-rows': { type: 'boolean' },
      });
      const program = onePositional(parsed, 'program file');
      if (typeof parsed.values.data !== 'string' || parsed.values.data === '') throw usageError('run needs --data <file>');
      format = formatOf(parsed.values);
      const ctx = cliContext([program, parsed.values.data], parsed.values['allow-rows'] === true);
      envelope = await runCommand({ program, data: parsed.values.data }, ctx, tools);
    } else if (command === 'open') {
      const parsed = parsedCommand(rest, {
        format: { type: 'string' },
        'allow-rows': { type: 'boolean' },
      });
      const file = onePositional(parsed, 'file');
      format = formatOf(parsed.values);
      const ctx = cliContext([file], parsed.values['allow-rows'] === true);
      envelope = await openCommand({ path: file }, ctx, tools);
    } else if (command === 'reproduce') {
      const parsed = parsedCommand(rest, {
        format: { type: 'string' },
        'allow-rows': { type: 'boolean' },
      });
      const receipt = onePositional(parsed, 'receipt.json');
      format = formatOf(parsed.values);
      const ctx = cliContext([receipt], parsed.values['allow-rows'] === true);
      envelope = await reproduceCommand({ receipt }, ctx, tools);
    } else if (command === 'mcp') {
      const parsed = parsedCommand(rest, {
        allow: { type: 'string', multiple: true },
        'allow-rows': { type: 'boolean' },
      });
      if (parsed.positionals.length !== 0) throw usageError('mcp takes no file positional');
      await mcpCommand({
        allow: ((parsed.values.allow ?? []) as string[]),
        allowRows: parsed.values['allow-rows'] === true,
      });
      return 0;
    } else {
      throw usageError(`unknown command ${command}`);
    }

    return writeEnvelope(envelope, format, io);
  } catch (e) {
    const code = errorCode(e);
    if (code === 'usage_error') io.stderr(`${USAGE}\nerror: ${errorMessage(e)}\n`);
    else io.stderr(`${code}: ${errorMessage(e)}\n`);
    return exitCode(code);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync.native(process.argv[1])).href) {
  process.exitCode = await main();
}
