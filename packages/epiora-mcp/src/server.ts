#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema, RootsListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { AccessPolicy, SessionStore, allTools, engines } from '@epiora/tools';
import type { ToolContext } from '@epiora/tools';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from './args.ts';

export function createServer(opts:{allow:string[];allowRows:boolean;sessions?:SessionStore}): Server {
  const server = new Server({name:'epiora-mcp',version:'1.2.0'},{capabilities:{tools:{}}});
  const ctx: ToolContext = {engines:engines(),sessions:opts.sessions??new SessionStore(),access:new AccessPolicy(opts.allow),allowRows:opts.allowRows};
  const tools=allTools();
  server.setRequestHandler(ListToolsRequestSchema, async () => ({tools:tools.map((t)=>({name:t.name,description:t.description,inputSchema:t.input,outputSchema:t.output}))}));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const tool=tools.find((t)=>t.name===req.params.name); if(!tool) throw new Error(`unknown tool ${req.params.name}`);
    try { const out=await tool.handler(req.params.arguments??{},ctx); return {content:[{type:'text',text:JSON.stringify(out)}],structuredContent:out}; }
    catch (e) {
      const code = (e as { code?: string }).code ?? 'internal_error';
      const message = e instanceof Error ? e.message : String(e);
      return { isError: true, content: [{ type: 'text', text: `${code}: ${message}` }] };
    }
  });
  const refreshRoots = async () => {
    try {
      const roots = await server.listRoots();
      ctx.access.setClientRoots(roots.roots.map((r) => r.uri));
    } catch {
      // A client without the roots capability simply grants no roots.
    }
  };
  server.oninitialized = () => { void refreshRoots(); };
  server.setNotificationHandler(RootsListChangedNotificationSchema, () => { void refreshRoots(); });
  return server;
}
export async function startServer(opts:{allow:string[];allowRows:boolean}): Promise<Server> {
  const s=createServer(opts); await s.connect(new StdioServerTransport()); return s;
}
if (process.argv[1] && import.meta.url===pathToFileURL(realpathSync.native(process.argv[1])).href) await startServer(parseArgs(process.argv.slice(2)));
