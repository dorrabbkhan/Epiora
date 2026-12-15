import { lstatSync, realpathSync } from 'node:fs';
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
    return realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

function exact(p: string): string {
  const resolved = path.resolve(inputPath(p));
  try {
    const st = lstatSync(resolved);
    if (st.isSymbolicLink() || !st.isFile()) return resolved;
    return realpathSync.native(resolved);
  } catch {
    try {
      return path.join(realpathSync.native(path.dirname(resolved)), path.basename(resolved));
    } catch {
      return resolved;
    }
  }
}

/** The filesystem boundary every file tool shares. Folder roots and `--allow`
 *  directories are canonicalized once. Exact-file roots canonicalize regular
 *  files but keep a final symlink literal so its target is not added implicitly;
 *  every candidate is realpath'd before comparison, so `.`/`..`, symlinks and
 *  Windows junctions cannot escape by spelling. */
export class AccessPolicy {
  private readonly startupRoots: string[] = [];
  private clientRoots: string[] = [];
  private readonly noAccessHelp: boolean;
  private readonly exactFiles: boolean;

  constructor(allowed: string[] = [], noAccessHelp = true, exactFiles = false) {
    this.noAccessHelp = noAccessHelp;
    this.exactFiles = exactFiles;
    this.startupRoots = allowed.map((root) => this.root(root));
  }

  private root(root: string): string {
    return this.exactFiles ? exact(root) : canonical(inputPath(root));
  }

  static async create(allow: string[]): Promise<AccessPolicy> {
    return new AccessPolicy(allow);
  }

  /** Replace the client-declared MCP root set. Server-start `--allow`
   *  roots are independent and remain in force. */
  setClientRoots(roots: string[]): void {
    this.clientRoots = [...new Set(roots.map((root) => this.root(root)))];
  }

  addRoot(root: string): void {
    const c = this.root(root);
    if (!this.clientRoots.some((x) => normalize(x) === normalize(c))) this.clientRoots.push(c);
  }

  get empty(): boolean {
    return this.startupRoots.length === 0 && this.clientRoots.length === 0;
  }

  get exactFileMode(): boolean {
    return this.exactFiles;
  }

  /** Resolve `input` to the real filesystem path after enforcing the
   *  root boundary. Missing write targets are resolved through their
   *  existing parent so a symlinked parent cannot smuggle a write out. */
  async resolve(input: string): Promise<string> {
    const raw = inputPath(input);
    let real: string;
    try {
      real = realpathSync.native(raw);
    } catch {
      try {
        real = path.join(realpathSync.native(path.dirname(raw)), path.basename(raw));
      } catch {
        real = path.resolve(raw);
      }
    }
    const roots = [...this.startupRoots, ...this.clientRoots];
    const allowed = this.exactFiles
      ? roots.some((root) => normalize(real) === normalize(root))
      : roots.some((root) => inside(real, root));
    if (allowed) return real;
    const help = this.empty && this.noAccessHelp
      ? ' Start the server with --allow <dir> or connect a client root.'
      : '';
    const boundary = this.exactFiles ? 'path is outside the exact allowed file set.' : 'path is outside every allowed folder.';
    throw new ToolError('path_not_allowed', `${boundary}${help}`);
  }
}
