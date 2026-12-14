import { randomUUID } from 'node:crypto';
import { ToolError } from './errors.ts';

export interface SourceEdge { name: string; size: number; sha256: string; dataset_hash: string }
export interface DatasetEntry {
  datasetId: string;
  name: string;
  version: number;
  snapshot: Uint8Array;
  sourceSnapshot: Uint8Array;
  rowCount: number;
  contentHash: string;
  sourceHash: string;
  source: SourceEdge[];
  links: unknown[];
  steps: string[];
  asOf: string;
  viewSha256: string;
  recipeSha256: string;
  settings: Record<string, unknown>;
  keyColumn?: string;
  linkedSources?: SourceEdge[];
}
export interface Session { sessionId: string; datasets: Map<string, DatasetEntry>; programs: Map<string, string> }

export class SessionStore {
  private sessions = new Map<string, Session>();
  create(): Session {
    const session = { sessionId: randomUUID(), datasets: new Map<string, DatasetEntry>(), programs: new Map<string, string>() };
    this.sessions.set(session.sessionId, session);
    return session;
  }
  get(id: string): Session {
    const s = this.sessions.get(id);
    if (!s) throw new ToolError('session_unknown', `session ${id} does not exist in this server process`);
    return s;
  }
  dataset(sessionId: string, datasetId: string): DatasetEntry {
    const d = this.get(sessionId).datasets.get(datasetId);
    if (!d) throw new ToolError('session_unknown', `dataset ${datasetId} does not exist in session ${sessionId}`);
    return d;
  }
  add(session: Session, d: Omit<DatasetEntry, 'datasetId'>): DatasetEntry {
    const entry = { ...d, datasetId: randomUUID() };
    session.datasets.set(entry.datasetId, entry);
    return entry;
  }
}
