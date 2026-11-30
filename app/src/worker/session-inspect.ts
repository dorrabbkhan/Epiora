// Introspection/resume helpers for the program editor (v1.1 Task 16):
// parse/plan without running, reopen the persisted session for a
// dataset/version, and page the materialized working view. Kept apart
// from lang.ts so both modules stay single-purpose and under the size
// rule.
import { rpc } from './errors';
import { lang } from './engines';
import { stateOf } from './lang-state';
import { gridPage } from './snapshot-codec';
import { setExecution, writeFormProblem } from './program-actions';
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

export async function parseCommand(text: string): Promise<unknown> {
  const langWasm = await lang();
  const program = langWasm.parseProgram(text) as { statements: { node: unknown }[] };
  if (program.statements.length !== 1) {
    throw rpc('internal_error', 'parseCommand takes exactly one command');
  }
  const node = program.statements[0]!.node as { manage?: unknown };
  if (node.manage === undefined) {
    throw rpc('internal_error', 'parseCommand expects a cleaning command');
  }
  return node.manage;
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
      ? stateOf(existing.id, getSessionMem(existing.id), recipeTextOf(getSessionMem(existing.id)))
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
    state: stateOf(session.sessionId, mem, recipeTextOf(mem)),
  };
}

/** Parse and plan `text` without running it: syntax position first,
 *  otherwise every unsupported command the planner reports. */
export async function checkProgram(
  text: string,
  programs: Record<string, string> = {},
  currentDatasetName?: string,
): Promise<ProgramCheck> {
  const langWasm = await lang();
  try {
    const actions = langWasm.planProgramWithSource(text, programs) as Record<string, unknown>[];
    const warnings: ProgramWarning[] = [];
    for (const action of actions) {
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
      const write = action.write as { line?: number; target?: unknown } | undefined;
      const writeProblem = write === undefined
        ? null
        : writeFormProblem(write.target, currentDatasetName);
      if (write !== undefined && writeProblem !== null) {
        warnings.push({ line: Number(write.line ?? 0), command: writeProblem, targetVersion: null });
      }
      const manage = action.manage as { line?: number; command?: unknown } | undefined;
      const set = manage === undefined ? null : setExecution(manage.command);
      if (manage !== undefined && set?.kind === 'unsupported') {
        warnings.push({ line: Number(manage.line ?? 0), command: set.detail, targetVersion: null });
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

/** The exact planned actions for `text`, resolving project `RUNPGM`s
 *  through `programs`; no program state is executed or changed. */
export async function planProgramActions(
  text: string,
  programs: Record<string, string> = {},
): Promise<unknown[]> {
  return (await lang()).planProgramWithSource(text, programs) as unknown[];
}

/** Page the materialized working view for the working-view bar. */
export function sessionPage(sessionId: string, offset: number, limit: number) {
  const s = getSessionMem(sessionId);
  if (s.view === null) throw rpc('snapshot_unavailable', 'the working view has not been materialized');
  return gridPage(s.view, offset, limit);
}
