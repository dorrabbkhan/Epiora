import type { Engines } from './engines.ts';
import type { SessionStore } from './session.ts';
import type { AccessPolicy } from './access.ts';
import type { Envelope } from './envelope.ts';

export type EntryPoint = 'local' | 'cli' | 'hosted';
export type JsonSchema = Record<string, unknown>;

export interface ToolContext {
  engines: Engines;
  sessions: SessionStore;
  access: AccessPolicy;
  allowRows: boolean;
}

export interface Tool<I = unknown, O = unknown> {
  name: string;
  description: string;
  input: JsonSchema;
  output: JsonSchema;
  expose: EntryPoint[];
  handler: (input: I, ctx: ToolContext) => Promise<Envelope<O>>;
}

export function defineTool<I, O>(def: {
  name: string;
  description: string;
  input: JsonSchema;
  output: JsonSchema;
  expose: Array<'local' | 'cli' | 'hosted'>;
  handler: (input: I, ctx: ToolContext) => Promise<Envelope<O>>;
}): Tool<I, O> {
  return def;
}
