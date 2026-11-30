// The session state crossing the worker boundary (v1.1 spec §5–6):
// recipe steps and hashes plus the current source identity and the
// replayed view's SET settings. Kept apart from lang.ts so the session
// module remains under the file-size rule.

export interface ViewSettings {
  process: 'undeleted' | 'both' | 'deleted';
  include_missing: boolean;
  deleted: boolean;
  statistics: 'none' | 'minimal' | 'intermediate' | 'complete';
  percents: boolean;
  ignore: boolean;
  select: boolean;
}

export interface SessionSource {
  datasetId: string;
  name: string;
  version: number;
}

/** `applyCommand`/`undoLast`/`runProgram`'s return — the recipe as the
 *  session keeps it, the replayed view's stamp, its current source and
 *  the SET state the replay produced. */
export interface SessionState {
  sessionId: string;
  steps: string[];
  recipeText: string;
  viewSha256: string;
  recipeSha256: string;
  source: SessionSource;
  settings: ViewSettings;
}

/** The Rust view defaults (ViewSettings::default): the first replay
 *  normally replaces these immediately, but a SessionMem must be typed
 *  before that first replay finishes. */
export function defaultViewSettings(): ViewSettings {
  return {
    process: 'undeleted',
    include_missing: false,
    deleted: false,
    statistics: 'complete',
    percents: true,
    ignore: false,
    select: true,
  };
}

interface StateInput {
  datasetId: string;
  datasetName: string;
  sourceVersion: number;
  steps: string[];
  viewSha256: string;
  recipeSha256: string;
  settings: ViewSettings;
}

/** One canonical constructor, so every RPC path reports the same
 *  post-READ source rather than the originally picked dataset. */
export function stateOf(sessionId: string, s: StateInput, recipeText: string): SessionState {
  return {
    sessionId,
    steps: [...s.steps],
    recipeText,
    viewSha256: s.viewSha256,
    recipeSha256: s.recipeSha256,
    source: { datasetId: s.datasetId, name: s.datasetName, version: s.sourceVersion },
    settings: { ...s.settings },
  };
}
