// Hosted calculator MCP (v1.2 plan Task 20, spec §4.5): a stateless
// Streamable HTTP MCP endpoint at /mcp serving the calculator tools
// only. Per-client rate limiting is the platform's (the static config
// export below — Netlify traffic rules, never a hand-rolled counter);
// overflow traffic is rewritten to /mcp/limited, where the call is
// answered 429 without ever touching the engine — and counted as
// rate_limited when the deploy context is production. H3: no request
// body, IP address or user agent is stored or logged anywhere in this
// file — the only record is one count per tool call keyed (UTC date,
// tool, outcome) in the blob store, and nothing is ever written to
// the console here.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { getStore } from '@netlify/blobs';
import Ajv, { type ValidateFunction } from 'ajv';
import type { Config, Context } from '@netlify/functions';
import { AccessPolicy } from '../../../packages/epiora-tools/src/access.ts';
import type { Tool, ToolContext } from '../../../packages/epiora-tools/src/define.ts';
import type { Engines } from '../../../packages/epiora-tools/src/engines.ts';
import { SessionStore } from '../../../packages/epiora-tools/src/session.ts';
import { calculatorTools } from '../../../packages/epiora-tools/src/tools/calculators.ts';
import {
  allToolNames,
  blobCountStore,
  countableToolName,
  coreEngine,
  isRateLimitedRequest,
  outcomeForError,
  rateLimitedResponse,
  rateLimitedToolNames,
  recordCount,
  utcDateKey,
  type CountStore,
  type KeyValueStore,
} from '../../../packages/epiora-tools/src/hosted.ts';
import { ToolError } from '../../../packages/epiora-tools/src/errors.ts';

// The hosted surface: the calculator tools whose schema marks them
// hosted. Assembled directly from the calculator module — never from
// the package index — so the bundle carries no dataset-side module:
// the sqlite import machinery is local-only and must not ship. The
// contract test in packages/epiora-tools (toolsFor('hosted')) and the
// endpoint's own list test pin the equivalence.
const HOSTED_TOOLS: Tool[] = calculatorTools().filter((t) => t.expose.includes('hosted'));

// The whole tool surface's names, schema-derived: the bucket a
// counted tool key is allowed to come from and the reference for
// telling a real but unhosted tool from a garbage name. Names outside
// it collapse to `unknown`, so no client-controlled string ever
// reaches the store (H3).
const ALL_TOOL_NAMES: ReadonlySet<string> = allToolNames();

// MCP 2025-11-25: validate every tool input against the schema the
// endpoint advertises before dispatch. The validator is hosted-only:
// it changes no local-server behaviour and its failures are typed
// `invalid_input`, so they are counted as caller input errors rather
// than engine failures. Ajv's error text names schema paths and
// keywords, never input values.
const inputAjv = new Ajv({ strict: false, allErrors: true, validateFormats: false });
const inputValidators = new Map<string, ValidateFunction>();
function validateToolInput(tool: Tool, input: unknown): void {
  let validate = inputValidators.get(tool.name);
  if (validate === undefined) {
    validate = inputAjv.compile(tool.input);
    inputValidators.set(tool.name, validate);
  }
  if (validate(input)) return;
  const error = new Error(`invalid input: ${inputAjv.errorsText(validate.errors)}`) as Error & { code?: string };
  error.code = 'invalid_input';
  throw error;
}

// Stateless calculator context: core engine only, no sessions, no
// file access, no row-level output. Built once per function instance;
// the wasm module itself is the expensive part and is cached inside
// coreEngine().
let cachedContext: ToolContext | undefined;
function hostedContext(): ToolContext {
  cachedContext ??= {
    engines: { core: coreEngine() } as Engines,
    sessions: new SessionStore(),
    access: new AccessPolicy([]),
    allowRows: false,
  };
  return cachedContext;
}

function unknownToolError(name: unknown): Error {
  const e = new Error(`unknown tool ${String(name)}`);
  (e as { code?: string }).code = 'unknown_tool';
  return e;
}

// The blob store is a singleton per function instance. Construction
// is lazy so importing this module outside the Netlify runtime (unit
// tests, local tooling) never touches the platform; any failure is
// swallowed inside recordCount — counting is best-effort (H3).
let cachedStore: CountStore | undefined;
function productionCountStore(): CountStore {
  cachedStore ??= blobCountStore(blobsKeyValue());
  return cachedStore;
}

function blobsKeyValue(): KeyValueStore {
  const store = getStore({ name: 'mcp-counts', consistency: 'strong' });
  return {
    async get(key) {
      const res = await store.getWithMetadata(key, { consistency: 'strong' });
      if (res === null || typeof res.data !== 'string') return null;
      return { value: res.data, ...(res.etag === undefined ? {} : { etag: res.etag }) };
    },
    async set(key, value, opts) {
      // The blobs API types the two conditions as mutually exclusive
      // (`never` on the other key), so exactly one is ever present.
      const options =
        opts?.onlyIfMatch !== undefined
          ? { onlyIfMatch: opts.onlyIfMatch }
          : opts?.onlyIfNew === true
            ? { onlyIfNew: true }
            : undefined;
      const write = await store.set(key, value, options);
      return { modified: write.modified };
    },
  };
}

function lazyProductionStore(): CountStore {
  return {
    increment: (tool, outcome, date) => productionCountStore().increment(tool, outcome, date),
  };
}

// The structural slice of the Functions v2 request context this
// endpoint reads. Deploy previews, branch deploys, local runs and a
// missing context all use the no-op store; only production counts.
type FunctionRequestContext = {
  deploy?: {
    context?: Context['deploy']['context'];
  };
};

const noCountStore: CountStore = {
  increment: async () => undefined,
};

function countStoreFor(context: FunctionRequestContext | undefined, productionStore: CountStore): CountStore {
  return context?.deploy?.context === 'production' ? productionStore : noCountStore;
}

/**
 * The request pipeline, injectable for tests: the count store is the
 * only dependency the platform supplies in production.
 */
export function createHandler(
  deps: { countStore?: CountStore; now?: () => Date } = {},
): (req: Request, context?: FunctionRequestContext) => Promise<Response> {
  const productionStore = deps.countStore ?? lazyProductionStore();
  const dateKey = () => utcDateKey((deps.now ?? (() => new Date()))());
  return async (req: Request, context?: FunctionRequestContext): Promise<Response> => {
    const store = countStoreFor(context, productionStore);
    if (isRateLimitedRequest(req)) {
      for (const tool of await rateLimitedToolNames(req, ALL_TOOL_NAMES)) {
        await recordCount(store, tool, 'rate_limited', dateKey());
      }
      return rateLimitedResponse();
    }

    const server = new Server({ name: 'epiora-mcp', version: '1.2.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: HOSTED_TOOLS.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.input,
        outputSchema: t.output,
      })),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (call) => {
      const countable = countableToolName(call.params.name, ALL_TOOL_NAMES);
      try {
        const tool = HOSTED_TOOLS.find((t) => t.name === call.params.name);
        let out;
        try {
          if (tool === undefined) {
            if (ALL_TOOL_NAMES.has(String(call.params.name))) {
              throw new ToolError('tool_not_hosted', `${String(call.params.name)} is not served by the hosted endpoint`);
            }
            throw unknownToolError(call.params.name);
          }
          const input = call.params.arguments ?? {};
          validateToolInput(tool, input);
          out = await tool.handler(input, hostedContext());
        } catch (error) {
          await recordCount(store, countable, outcomeForError(error), dateKey());
          throw error;
        }
        await recordCount(store, countable, 'ok', dateKey());
        return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out } as never;
      } catch (e) {
        const code = (e as { code?: unknown })?.code;
        const message = e instanceof Error ? e.message : String(e);
        return {
          isError: true,
          content: [{ type: 'text', text: `${typeof code === 'string' ? code : 'internal_error'}: ${message}` }],
        } as never;
      }
    });

    // No sessionIdGenerator: stateless mode — each request is a fresh
    // transport and there is no session state to carry (spec §4.5).
    const transport = new WebStandardStreamableHTTPServerTransport({
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      return await transport.handleRequest(req);
    } finally {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  };
}

export default createHandler();

// Statically analysable on purpose: the CLI reads this object without
// executing the bundle, so it must stay a plain literal. The rate
// limit is the platform's own per-client rule — 100 requests per 60 s
// for each (ip, domain) pair — with overflow rewritten to the
// limited path so production still counts the rate_limited outcome
// (H3) instead of it vanishing into a bare edge 429.
export const config: Config = {
  path: ['/mcp', '/mcp/limited'],
  rateLimit: {
    action: 'rewrite',
    to: '/mcp/limited',
    windowLimit: 100,
    windowSize: 60,
    aggregateBy: ['ip', 'domain'],
  },
};
