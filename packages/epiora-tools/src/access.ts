import { promises as fs, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolError } from './errors.ts';

function normalize(p: string): string {
  const n = path.normalize(p);
  return process.platform === 'win32' ? n.replaceAll('/', '\\').toLowerCase() : n;
}

function inside(candidate: string, root: string): boolean {
  const c = normalize(candidate);
  const r = normalize(root);
  if (c === r) return true;
  const sep = path.sep;
  return c.startsWith(r.endsWith(sep) ? r : r + sep);
}

function inputPath(p: string): string {
  if (!p.startsWith('file://')) return p;
  return fileURLToPath(p);
}

function canonical(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** The filesystem boundary every file tool shares. Roots and `--allow`
 *  directories are canonicalized once; every candidate is realpath'd
 *  before comparison, so `.`/`..`, symlinks and Windows junctions
 *  cannot escape by spelling. */
export class AccessPolicy {
  private readonly startupRoots: string[] = [];
  private clientRoots: string[] = [];
  private readonly noAccessHelp: boolean;

  constructor(allowed: string[] = [], noAccessHelp = true) {
    this.noAccessHelp = noAccessHelp;
    this.startupRoots = allowed.map((root) => canonical(inputPath(root)));
  }

  static async create(allow: string[]): Promise<AccessPolicy> {
    return new AccessPolicy(allow);
  }

  /** Replace the client-declared MCP root set. Server-start `--allow`
   *  roots are independent and remain in force. */
  setClientRoots(roots: string[]): void {
    this.clientRoots = [...new Set(roots.map((root) => canonical(inputPath(root))))];
  }

  addRoot(root: string): void {
    const c = canonical(inputPath(root));
    if (!this.clientRoots.some((x) => normalize(x) === normalize(c))) this.clientRoots.push(c);
  }

  get empty(): boolean {
    return this.startupRoots.length === 0 && this.clientRoots.length === 0;
  }

  /** Resolve `input` to the real filesystem path after enforcing the
   *  root boundary. Missing write targets are resolved through their
   *  existing parent so a symlinked parent cannot smuggle a write out. */
  async resolve(input: string): Promise<string> {
    const raw = inputPath(input);
    let real: string;
    try {
      real = await fs.realpath(raw);
    } catch {
      try {
        real = path.join(await fs.realpath(path.dirname(raw)), path.basename(raw));
      } catch {
        real = path.resolve(raw);
      }
    }
    const roots = [...this.startupRoots, ...this.clientRoots];
    if (roots.some((root) => inside(real, root))) return real;
    const help = this.empty && this.noAccessHelp
      ? ' Start the server with --allow <dir> or connect a client root.'
      : '';
    throw new ToolError('path_not_allowed', `path is outside every allowed folder.${help}`);
  }
}
