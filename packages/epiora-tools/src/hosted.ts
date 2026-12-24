// Hosted-entry-point adapters (v1.2 plan Task 20, spec §4.5 and H3).
//
// H3 is the hard rule this file exists inside: the hosted endpoint
// stores and logs no request body, no IP address and no user agent.
// Its only record is one count per tool call keyed (UTC date, tool
// name, outcome ∈ ok | engine_error | invalid_input | rate_limited).
// Everything below is written so that rule holds by construction:
//
// - The count key's tool dimension is bucketed through
//   `countableToolName`, so a client-controlled string can never
//   become a stored key; only names of the real tool surface survive
//   and everything else is the constant `unknown`.
// - `recordCount` swallows every store failure: counting is
//   best-effort analytics and must never break, delay or alter a
//   tool answer, and a store error must never become a log line
//   carrying request data.
// - Nothing here ever receives — let alone persists — input values,
//   client addresses or headers.
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { schemaDir } from './schema.ts';

export type HostedOutcome = 'ok' | 'engine_error' | 'invalid_input' | 'rate_limited';

/** Bucket for any requested tool name outside the real surface. */
export const UNKNOWN_TOOL = 'unknown';

/** UTC calendar date a count is keyed by (`YYYY-MM-DD`). */
export function utcDateKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * The tool dimension of a count key. Only names of the real tool
 * surface are countable; anything else — garbage, probe strings,
 * fuzzed markers — collapses into the constant `unknown` bucket so
 * no client-controlled string ever enters the count store.
 */
export function countableToolName(name: unknown, known: ReadonlySet<string>): string {
  return typeof name === 'string' && known.has(name) ? name : UNKNOWN_TOOL;
}

let cachedToolNames: ReadonlySet<string> | undefined;

/**
 * The names of the whole tool surface — hosted or not — derived from
 * the schema registry: every tool has exactly one schema file whose
 * file name is the tool name, so the directory listing is the
 * authoritative list without importing the dataset-side modules (the
 * hosted bundle must stay free of them). Used to tell a real but
 * unhosted tool (`tool_not_hosted`) from a garbage name
 * (`unknown_tool`), and to bucket count keys so no client-controlled
 * string reaches the store (H3).
 */
export function allToolNames(): ReadonlySet<string> {
  cachedToolNames ??= new Set(
    readdirSync(schemaDir())
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -'.json'.length)),
  );
  return cachedToolNames;
}

// Tool-layer usage errors (the nine stable tool codes of
// docs/mcp/tools.md, plus the calculator surface's own usage codes),
// hosted schema-validation failures and the engine's typed calculator
// input errors classify as `invalid_input`: the call itself was never
// a valid hosted invocation. Every other engine, import or language
// failure — and any unexpected internal failure — is `engine_error`:
// a well-formed call whose computation failed. The classes measure
// endpoint use; they are never returned to the client and alter no
// message.
const INVALID_INPUT_CODES: ReadonlySet<string> = new Set([
  'path_not_allowed',
  'session_unknown',
  'receipt_mismatch',
  'tool_not_hosted',
  'rows_not_allowed',
  'file_not_found',
  'file_unreadable',
  'file_unwritable',
  'legacy_database_ambiguous',
  'calc_unknown',
  'calc_input_missing',
  'calc_input_out_of_range',
  'invalid_input',
  'invalid_options',
  'unknown_tool',
]);

/** Outcome class for an error thrown out of a tool dispatch. */
export function outcomeForError(e: unknown): 'engine_error' | 'invalid_input' {
  const code = (e as { code?: unknown })?.code;
  return typeof code === 'string' && INVALID_INPUT_CODES.has(code) ? 'invalid_input' : 'engine_error';
}

/** One increment of the daily count store. */
export interface CountStore {
  increment(tool: string, outcome: HostedOutcome, date?: string): Promise<void>;
}

/**
 * Count one call. Every failure is swallowed: the count is
 * best-effort measurement, never part of the answer, and a counting
 * failure must not surface in the response, the logs or the runtime's
 * unhandled-rejection channel.
 */
export async function recordCount(
  store: CountStore,
  tool: string,
  outcome: HostedOutcome,
  date: string = utcDateKey(),
): Promise<void> {
  try {
    await store.increment(tool, outcome, date);
  } catch {
    // best-effort: a counting failure is invisible by design (H3).
  }
}

/**
 * In-memory count store — the test seam for the hosted pipeline and
 * the reference implementation of the counting shape:
 * date → tool → outcome → n.
 */
export function memoryCountStore(): CountStore & {
  snapshot(): Record<string, Record<string, Record<string, number>>>;
} {
  const days = new Map<string, Map<string, Map<string, number>>>();
  return {
    async increment(tool, outcome, date = utcDateKey()) {
      let day = days.get(date);
      if (!day) days.set(date, (day = new Map()));
      let tools = day.get(tool);
      if (!tools) day.set(tool, (tools = new Map()));
      tools.set(outcome, (tools.get(outcome) ?? 0) + 1);
    },
    snapshot() {
      const out: Record<string, Record<string, Record<string, number>>> = {};
      for (const [date, day] of days) {
        out[date] = {};
        for (const [tool, outcomes] of day) {
          out[date]![tool] = Object.fromEntries(outcomes);
        }
      }
      return out;
    },
  };
}

/**
 * Minimal conditional key-value primitive the production count store
 * is built on — satisfied by a Netlify Blobs store in the function
 * and by test doubles. The count blob is one small JSON object per
 * UTC date: `{ <tool>: { <outcome>: n } }`; keys and values contain
 * no input data by construction (H3).
 */
export interface KeyValueStore {
  get(key: string): Promise<{ value: string; etag?: string } | null>;
  set(
    key: string,
    value: string,
    opts?: { onlyIfMatch?: string; onlyIfNew?: boolean },
  ): Promise<{ modified: boolean }>;
}

type DayCounts = Record<string, Record<string, number>>;

/**
 * Production counting over a conditional blob store: read–modify–write
 * the day blob with optimistic concurrency, retrying lost races.
 * Counts are approximate analytics (H3) — a race lost after every
 * retry is dropped silently rather than surfaced anywhere.
 */
export function blobCountStore(kv: KeyValueStore, retries = 4): CountStore {
  return {
    async increment(tool, outcome, date = utcDateKey()) {
      for (let attempt = 0; attempt < retries; attempt += 1) {
        const current = await kv.get(date);
        const counts: DayCounts = current ? (JSON.parse(current.value) as DayCounts) : {};
        const tools = counts[tool] ?? {};
        tools[outcome] = (tools[outcome] ?? 0) + 1;
        counts[tool] = tools;
        const write = await kv.set(
          date,
          JSON.stringify(counts),
          current?.etag !== undefined ? { onlyIfMatch: current.etag } : { onlyIfNew: true },
        );
        if (write.modified) return;
      }
    },
  };
}

/** Path the platform rate limiter rewrites overflow traffic to. */
export const RATE_LIMITED_PATH = '/mcp/limited';

/** Whether this request arrived at the rate-limit overflow path. */
export function isRateLimitedRequest(request: Request): boolean {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  return path === RATE_LIMITED_PATH;
}

/**
 * Best-effort tool names for rate-limited calls — one entry per
 * `tools/call` in the rewritten request's body, including every call
 * in a JSON-RPC batch. The body is read only to recover which tools
 * the client called; nothing else is looked at and nothing is kept
 * (H3). Any parse failure — or a body carrying no tools/call — counts
 * once under `unknown`, as does any name outside the real surface.
 */
export async function rateLimitedToolNames(request: Request, known: ReadonlySet<string>): Promise<string[]> {
  try {
    const body: unknown = await request.json();
    const messages = Array.isArray(body) ? body : [body];
    const calls = messages.filter(
      (m): m is { params?: { name?: unknown } } =>
        typeof m === 'object' && m !== null && (m as { method?: unknown }).method === 'tools/call',
    );
    if (calls.length === 0) return [UNKNOWN_TOOL];
    return calls.map((call) => countableToolName(call?.params?.name, known));
  } catch {
    return [UNKNOWN_TOOL];
  }
}

/** The 429 answer for the overflow path — no tool output, no data. */
export function rateLimitedResponse(): Response {
  return new Response(JSON.stringify({ error: 'rate_limited' }), {
    status: 429,
    headers: { 'content-type': 'application/json' },
  });
}

let cachedCore: unknown;

/**
 * The Node build of the core engine wasm — the only module the
 * hosted calculators need (the dataset modules stay local-only).
 * Resolution order: the packaged npm layout (`wasm/` inside the
 * package), then `<root>/crates/epiora-wasm/pkg-node/` for each root
 * candidate — the source-tree layout of this repo and, because both
 * are exactly three directories deep, the Netlify bundle layout in
 * which this file's import.meta.url is the bundled entry point.
 */
export function coreEngine(): Record<string, unknown> {
  if (cachedCore !== undefined) return cachedCore as Record<string, unknown>;
  const require = createRequire(import.meta.url);
  const moduleFile = 'epiora_wasm.js';
  const candidates = [fileURLToPath(new URL(`../wasm/epiora-wasm/${moduleFile}`, import.meta.url))];
  for (const root of [fileURLToPath(new URL('../../../', import.meta.url)), process.cwd()]) {
    const base = root.endsWith('/') ? root : `${root}/`;
    candidates.push(`${base}crates/epiora-wasm/pkg-node/${moduleFile}`);
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      cachedCore = require(candidate);
      return cachedCore as Record<string, unknown>;
    }
  }
  throw new Error('epiora-wasm Node build not found: build crates/epiora-wasm/pkg-node');
}
