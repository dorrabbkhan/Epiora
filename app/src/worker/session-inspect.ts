// Introspection/resume helpers for the program editor (v1.1 Task 16):
// parse/plan without running, reopen the persisted session for a
// dataset/version, and page the materialized working view. Kept apart
// from lang.ts so both modules stay single-purpose and under the size
// rule.
import { rpc } from './errors';
import { lang } from './engines';
import { gridPage } from './snapshot-codec';
import {
  getSessionMem,
  hasSessionMem,
  openSession,
  resumeSession,
  recipeTextOf,
  type Session,
  type SessionState,
} from './lang';
import * as sessionsRepo from '../store/repo/sessions';
import type { Store } from '../store/types';
import { pt } from '../ui/program-strings';

/** One unsupported-command warning produced by `checkProgram`. */
export interface ProgramWarning {
  line: number;
  command: string;
  targetVersion: string | null;
}

/** `checkProgram`'s structured parse/warning pass. */
export interface ProgramCheck {
  syntax: { line: number; column: number; message: string } | null;
  warnings: ProgramWarning[];
}

/** Open the matching persisted session when one exists, else start a
 *  fresh one. The Analysis workspace has one session per
 *  dataset/version, which is what makes reload restoration cheap. */
export async function openOrResumeSession(
  store: Store,
  projectId: string,
  datasetId: string,
  version: number,
): Promise<Session & { state: SessionState }> {
  const existing = (await sessionsRepo.sessions(store, projectId)).find(
    (row) => row.sourceDataset === datasetId && row.sourceVersion === version,
  );
  if (existing !== undefined) {
    const state = hasSessionMem(existing.id)
      ? {
          sessionId: existing.id,
          steps: [...getSessionMem(existing.id).steps],
          recipeText: recipeTextOf(getSessionMem(existing.id)),
          viewSha256: getSessionMem(existing.id).viewSha256,
          recipeSha256: getSessionMem(existing.id).recipeSha256,
        }
      : await resumeSession(store, existing.id);
    return {
      sessionId: existing.id,
      projectId,
      datasetId,
      sourceVersion: version,
      asOf: existing.asOf,
      recipeText: existing.recipeText,
      state,
    };
  }
  const session = await openSession(store, projectId, datasetId, version);
  const mem = getSessionMem(session.sessionId);
  return {
    ...session,
    state: {
      sessionId: session.sessionId,
      steps: [...mem.steps],
      recipeText: recipeTextOf(mem),
      viewSha256: mem.viewSha256,
      recipeSha256: mem.recipeSha256,
    },
  };
}

/** Parse and plan `text` without running it: syntax position first,
 *  otherwise every unsupported command the planner reports. */
export async function checkProgram(
  text: string,
  programs: Record<string, string> = {},
): Promise<ProgramCheck> {
  const langWasm = await lang();
  try {
    const actions = langWasm.planProgramWithSource(text, programs) as Record<string, unknown>[];
    const warnings: ProgramWarning[] = [];
    for (const action of actions) {
      const read = action.read as { line?: number } | undefined;
      if (read !== undefined) {
        warnings.push({
          line: Number(read.line ?? 0),
          command: pt.editor.readUnsupported,
          targetVersion: null,
        });
      }
      const u = action.unsupported as
        | { line?: number; command?: string; text?: string; target_version?: string | null }
        | undefined;
      if (u !== undefined) {
        warnings.push({
          line: Number(u.line ?? 0),
          command: String(u.command ?? u.text ?? ''),
          targetVersion: typeof u.target_version === 'string' ? u.target_version : null,
        });
      }
    }
    return { syntax: null, warnings };
  } catch (e) {
    const err = e as { code?: unknown; message?: unknown };
    if (err.code === 'pgm_syntax') {
      const m = /syntax error at (\d+):(\d+): (.*)/.exec(String(err.message ?? e));
      return {
        syntax: {
          line: Number(m?.[1] ?? 1),
          column: Number(m?.[2] ?? 1),
          message: String(m?.[3] ?? err.message ?? e),
        },
        warnings: [],
      };
    }
    throw e;
  }
}

/** Page the materialized working view for the working-view bar. */
export function sessionPage(sessionId: string, offset: number, limit: number) {
  const s = getSessionMem(sessionId);
  if (s.view === null) throw rpc('snapshot_unavailable', 'the working view has not been materialized');
  return gridPage(s.view, offset, limit);
}
