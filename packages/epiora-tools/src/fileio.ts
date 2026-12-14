import { promises as fs } from 'node:fs';
import path from 'node:path';
import { sha256Hex } from './canonical.ts';
import { ToolError } from './errors.ts';
import type { AccessPolicy } from './access.ts';

export async function readAllowed(access: AccessPolicy, input: string): Promise<{ resolved:string; bytes:Uint8Array; name:string; size:number; sha256:string }> {
  const resolved = await access.resolve(input);
  let st; try { st = await fs.stat(resolved); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new ToolError('file_not_found', `no file at ${input}`); throw new ToolError('file_unreadable', `cannot read ${input}`); }
  if (!st.isFile()) throw new ToolError('file_unreadable', `${input} is not a file`);
  let bytes; try { bytes = new Uint8Array(await fs.readFile(resolved)); } catch { throw new ToolError('file_unreadable', `cannot read ${input}`); }
  return { resolved, bytes, name: path.basename(resolved), size: bytes.length, sha256: sha256Hex(bytes) };
}
