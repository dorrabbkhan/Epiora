// Hosted calculator MCP tests (v1.2 plan Task 20, spec §4.5, H3).
// The pipeline runs in process: `createHandler` is the same wiring the
// Netlify function default-exports, with the count store and clock
// injected. Nothing here may ever log or store a request body, an
// input value, an IP address or a user agent — the only record is one
// count per tool call keyed (UTC date, tool, outcome).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  AccessPolicy,
  canonicalJson,
  SessionStore,
  toolsFor,
} from '../../../packages/epiora-tools/src/index.ts';
import {
  coreEngine,
  memoryCountStore,
  utcDateKey,
  type CountStore,
} from '../../../packages/epiora-tools/src/hosted.ts';
import { createHandler } from './mcp.mts';

const COUNT_NOW = new Date('2026-12-23T12:00:00.000Z');
const COUNT_DATE = utcDateKey(COUNT_NOW);

type RpcResult = {
  tools?: Array<{ name: string }>;
  isError?: boolean;
  content?: Array<{ text?: unknown }>;
  structuredContent?: Record<string, unknown>;
  [key: string]: unknown;
};
type Json = { result?: RpcResult; error?: unknown };
type TestFunctionContext = { deploy?: { context?: string } };

function fixtureInputs(): unknown {
  const file = fileURLToPath(
    new URL('../../../fixtures/calc/two_by_two/case_control.json', import.meta.url),
  );
  return (JSON.parse(readFileSync(file, 'utf8')) as { inputs: unknown }).inputs;
}

function rpc(method: string, params?: unknown, id: number | string = 1): Json {
  return { jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) } as Json;
}

async function post(
  handler: (req: Request, context?: TestFunctionContext) => Promise<Response>,
  body: unknown,
  path = '/mcp',
  context?: TestFunctionContext,
): Promise<{ status: number; json: Json }> {
  const req = new Request(`https://epiora.test${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(body),
  });
  const res = await handler(req, context);
  const text = await res.text();
  return { status: res.status, json: text === '' ? null : JSON.parse(text) };
}

function handlerWith(store: CountStore): (req: Request) => Promise<Response> {
  const handler = createHandler({ countStore: store, now: () => COUNT_NOW });
  return (req) => handler(req, { deploy: { context: 'production' } });
}

function counts(store: CountStore): Record<string, number> {
  const flat: Record<string, number> = {};
  const snap = memorySnapshot(store);
  for (const [date, tools] of Object.entries(snap)) {
    for (const [tool, outcomes] of Object.entries(tools)) {
      for (const [outcome, n] of Object.entries(outcomes)) {
        flat[`${date}|${tool}|${outcome}`] = n;
      }
    }
  }
  return flat;
}

function memorySnapshot(store: CountStore): Record<string, Record<string, Record<string, number>>> {
  return (store as ReturnType<typeof memoryCountStore>).snapshot();
}

describe('hosted calculator MCP', () => {
  it('hosted_lists_calculator_tools_only', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    await post(handler, rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'test', version: '0' },
    }));
    const res = await post(handler, rpc('tools/list'));
    expect(res.status).toBe(200);
    const names = (res.json.result?.tools ?? []).map((t) => t.name).sort();
    expect(names).toEqual([
      'describe_calculator',
      'list_calculators',
      'run_calculator',
      'which_calculator',
    ]);
  });

  it('dataset_tool_is_tool_not_hosted', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    const res = await post(handler, rpc('tools/call', {
      name: 'freq',
      arguments: {
        session_id: 's', dataset_id: 'd', variables: ['X'],
        stratify_by: null, include_missing: false, ci_method: 'clopper_pearson',
      },
    }));
    expect(res.status).toBe(200);
    expect(res.json.result?.isError).toBe(true);
    expect(String(res.json.result?.content?.[0]?.text)).toMatch(/^tool_not_hosted/);
    // The call is counted once, by tool name, as invalid input on the hosted surface.
    const flat = counts(store);
    expect(flat[`${COUNT_DATE}|freq|invalid_input`]).toBe(1);
  });

  it('schema_violation_is_invalid_input_response_and_count', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    const res = await post(handler, rpc('tools/call', {
      name: 'list_calculators',
      arguments: { keyword: 42 },
    }));
    expect(res.status).toBe(200);
    expect(res.json.result?.isError).toBe(true);
    expect(String(res.json.result?.content?.[0]?.text)).toMatch(/^invalid_input/);
    const flat = counts(store);
    expect(flat[`${COUNT_DATE}|list_calculators|invalid_input`]).toBe(1);
    expect(flat[`${COUNT_DATE}|list_calculators|engine_error`]).toBeUndefined();
  });

  it('calc_input_missing_is_counted_invalid_input', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    const res = await post(handler, rpc('tools/call', {
      name: 'run_calculator',
      arguments: { id: 'proportion', inputs: { denominator: 30 } },
    }));
    expect(res.status).toBe(200);
    expect(res.json.result?.isError).toBe(true);
    expect(String(res.json.result?.content?.[0]?.text)).toMatch(/^calc_input_missing/);
    const flat = counts(store);
    expect(flat[`${COUNT_DATE}|run_calculator|invalid_input`]).toBe(1);
    expect(flat[`${COUNT_DATE}|run_calculator|engine_error`]).toBeUndefined();
  });

  it('calc_input_out_of_range_is_counted_invalid_input', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    const res = await post(handler, rpc('tools/call', {
      name: 'run_calculator',
      arguments: { id: 'proportion', inputs: { numerator: -1, denominator: 30 } },
    }));
    expect(res.status).toBe(200);
    expect(res.json.result?.isError).toBe(true);
    expect(String(res.json.result?.content?.[0]?.text)).toMatch(/^calc_input_out_of_range/);
    const flat = counts(store);
    expect(flat[`${COUNT_DATE}|run_calculator|invalid_input`]).toBe(1);
    expect(flat[`${COUNT_DATE}|run_calculator|engine_error`]).toBeUndefined();
  });

  it('valid_tool_call_is_counted_ok', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    const res = await post(handler, rpc('tools/call', {
      name: 'list_calculators',
      arguments: {},
    }));
    expect(res.status).toBe(200);
    expect(res.json.result?.isError).not.toBe(true);
    const flat = counts(store);
    expect(flat[`${COUNT_DATE}|list_calculators|ok`]).toBe(1);
  });

  it('counts_only_in_production_context', async () => {
    const call = rpc('tools/call', {
      name: 'run_calculator',
      arguments: { id: 'two_by_two', inputs: fixtureInputs() },
    }, 42);

    async function run(context?: TestFunctionContext) {
      const store = memoryCountStore();
      const handler = createHandler({ countStore: store, now: () => COUNT_NOW });
      const res = await post(handler, call, '/mcp', context);
      return { store, res };
    }

    const production = await run({ deploy: { context: 'production' } });
    expect(production.res.status).toBe(200);
    expect(production.res.json.result?.isError).not.toBe(true);
    const productionResult = production.res.json.result?.structuredContent?.result;
    expect(productionResult).toBeDefined();
    expect(counts(production.store)[`${COUNT_DATE}|run_calculator|ok`]).toBe(1);

    const nonProductionContexts: Array<TestFunctionContext | undefined> = [
      { deploy: { context: 'deploy-preview' } },
      { deploy: { context: 'branch-deploy' } },
      { deploy: {} },
      undefined,
    ];
    for (const context of nonProductionContexts) {
      const nonProduction = await run(context);
      expect(nonProduction.res.status).toBe(production.res.status);
      expect(nonProduction.res.json.result?.isError).not.toBe(true);
      expect(canonicalJson(nonProduction.res.json.result?.structuredContent?.result)).toBe(
        canonicalJson(productionResult),
      );
      expect(memorySnapshot(nonProduction.store)).toEqual({});
    }
  });

  it('hosted_result_equals_local_result', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    const inputs = fixtureInputs();
    const hostedRes = await post(handler, rpc('tools/call', {
      name: 'run_calculator',
      arguments: { id: 'two_by_two', inputs },
    }));
    expect(hostedRes.status).toBe(200);
    const hostedEnv = hostedRes.json.result?.structuredContent;
    expect(hostedEnv).toBeDefined();

    const localTool = toolsFor('local').find((t) => t.name === 'run_calculator');
    expect(localTool).toBeDefined();
    const ctx = {
      engines: { core: coreEngine() } as never,
      sessions: new SessionStore(),
      access: new AccessPolicy([]),
      allowRows: false,
    };
    const localEnv = await localTool!.handler({ id: 'two_by_two', inputs } as never, ctx);
    expect(canonicalJson(hostedEnv!.result)).toBe(canonicalJson(localEnv.result));
    // Counted exactly once as ok under the UTC date key.
    const flat = counts(store);
    expect(flat[`${COUNT_DATE}|run_calculator|ok`]).toBe(1);
  });

  it('no_input_value_in_logs_or_counts', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    const markers = {
      calculator: 'zzmarker-calc-7f3a9c21',
      value: 'zzmarker-value-5e1b8d04',
      tool: 'zzmarker-tool-92c6ab77',
    };
    const seen: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        seen.push(args.map((a) => String(a)).join(' '));
      });
    }
    try {
      // Marker inside an input value that reaches the engine's typed errors.
      await post(handler, rpc('tools/call', {
        name: 'run_calculator',
        arguments: { id: 'two_by_two', inputs: { strata: markers.value } },
      }));
      // Marker as an unknown calculator id — the error message itself echoes it.
      await post(handler, rpc('tools/call', {
        name: 'run_calculator',
        arguments: { id: markers.calculator, inputs: {} },
      }));
      // Marker as an unknown tool name.
      await post(handler, rpc('tools/call', { name: markers.tool, arguments: {} }));
      // A well-formed call in between, so ok counts exist too.
      await post(handler, rpc('tools/call', {
        name: 'run_calculator',
        arguments: { id: 'two_by_two', inputs: fixtureInputs() },
      }));
    } finally {
      vi.restoreAllMocks();
    }
    const haystack = `${seen.join('\n')}\n${JSON.stringify(memorySnapshot(store))}`;
    for (const marker of Object.values(markers)) {
      expect(haystack.includes(marker)).toBe(false);
    }
    // The fuzzed calls were still counted: two run_calculator failures under
    // the tool name, one unknown-tool call under the constant bucket.
    const flat = counts(store);
    const today = COUNT_DATE;
    const runFailures = ['engine_error', 'invalid_input']
      .map((o) => flat[`${today}|run_calculator|${o}`] ?? 0)
      .reduce((a, b) => a + b, 0);
    expect(runFailures).toBe(2);
    expect(flat[`${today}|unknown|invalid_input`]).toBe(1);
    expect(flat[`${today}|run_calculator|ok`]).toBe(1);
  });

  it('rate_limited_outcome_counted', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    // The platform rate limiter rewrites overflow traffic to the limited
    // path; the body still names the tool the client called.
    const res = await post(handler, rpc('tools/call', {
      name: 'run_calculator',
      arguments: { id: 'two_by_two', inputs: fixtureInputs() },
    }), '/mcp/limited');
    expect(res.status).toBe(429);
    const flat = counts(store);
    expect(flat[`${COUNT_DATE}|run_calculator|rate_limited`]).toBe(1);
    // A rate-limited call never reaches the engine: no ok count exists.
    expect(flat[`${COUNT_DATE}|run_calculator|ok`]).toBeUndefined();
  });

  it('rate_limited_batch_counts_every_tool_call', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    const batch = [
      rpc('tools/call', { name: 'list_calculators', arguments: {} }, 1),
      rpc('tools/call', {
        name: 'run_calculator',
        arguments: { id: 'two_by_two', inputs: fixtureInputs() },
      }, 2),
    ];
    const res = await post(handler, batch, '/mcp/limited');
    expect(res.status).toBe(429);
    const flat = counts(store);
    expect(flat[`${COUNT_DATE}|list_calculators|rate_limited`]).toBe(1);
    expect(flat[`${COUNT_DATE}|run_calculator|rate_limited`]).toBe(1);
  });

  it('rate_limited_unparseable_body_counted_as_unknown_tool', async () => {
    const store = memoryCountStore();
    const handler = handlerWith(store);
    const req = new Request('https://epiora.test/mcp/limited', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'this is not json',
    });
    const res = await handler(req);
    expect(res.status).toBe(429);
    const flat = counts(store);
    expect(flat[`${COUNT_DATE}|unknown|rate_limited`]).toBe(1);
  });
});

describe('listing pack', () => {
  it('server_json_matches_remote_registry_shape', () => {
    const file = fileURLToPath(new URL('../../../docs/mcp/server.json', import.meta.url));
    const doc = JSON.parse(readFileSync(file, 'utf8')) as {
      name: string;
      description: string;
      version: string;
      remotes: Array<{ type: string; url: string }>;
      [key: string]: unknown;
    };
    expect(doc.$schema).toBe(
      'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
    );
    expect(doc.name).toBe('org.epiora/mcp');
    expect(doc.version).toBe('1.2.1');
    expect(doc.websiteUrl).toBe('https://epiora-dev.netlify.app/use-with-ai');
    // The registry schema caps description at 100 characters.
    expect(doc.description.length).toBeGreaterThan(0);
    expect(doc.description.length).toBeLessThanOrEqual(100);
    expect(doc.remotes).toEqual([
      { type: 'streamable-http', url: 'https://epiora-dev.netlify.app/mcp' },
    ]);
  });
});
