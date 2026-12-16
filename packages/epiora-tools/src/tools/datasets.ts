import path from 'node:path';
import { promises as fs } from 'node:fs';
import { defineTool, type Tool } from '../define.ts';
import { metadataEnvelope } from '../envelope.ts';
import { inputSchema, outputSchema, toolDescription, toolExpose } from '../schema.ts';
import { readAllowed } from '../fileio.ts';
import { snapshotFields, gridPage } from '../snapshot.ts';
import { sha256Hex } from '../canonical.ts';
import { ToolError } from '../errors.ts';
import { openLegacyFile } from '../legacy-open.ts';
import { openBridgeFile } from '../bridge-open.ts';

function csvText(bytes: Uint8Array): string {
  const page = gridPage(bytes,0,Number.MAX_SAFE_INTEGER); const esc=(s:string|null)=>s===null?'':/[",\n]/.test(s)?`"${s.replaceAll('"','""')}"`:s;
  return `${page.columns.map((c)=>esc(c.name)).join(',')}\n${page.rows.map((r)=>r.map(esc).join(',')).join('\n')}\n`;
}

export function datasetTools(): Tool[] {
  return [
    defineTool({ name:'open_file', description:toolDescription('open_file'), input:inputSchema('open_file'), output:outputSchema('open_file'), expose:toolExpose('open_file'), handler: async (input:any, ctx) => {
      const f = await readAllowed(ctx.access,input.path);
      const session = ctx.sessions.create();
      if (/\.(prj|mdb|accdb|db)$/i.test(f.name)) {
        const opened = await openLegacyFile(ctx,{name:f.name,bytes:f.bytes,resolved:f.resolved},session);
        return metadataEnvelope({
          session_id:session.sessionId,
          datasets:opened.datasets.map((d)=>({dataset_id:d.datasetId,name:d.name,row_count:d.rowCount,content_hash:d.contentHash})),
          source:opened.source,
          import_report:opened.importReport,
        });
      }
      const bridgeOpened = await openBridgeFile(ctx,input,f,session);
      if (bridgeOpened !== null) {
        return metadataEnvelope({
          session_id:session.sessionId,
          datasets:bridgeOpened.datasets.map((d)=>({dataset_id:d.datasetId,name:d.name,row_count:d.rowCount,content_hash:d.contentHash})),
          source:bridgeOpened.source,
          import_report:bridgeOpened.importReport,
        });
      }
      if (!/\.(csv|tsv|xls|xlsx|ods)$/i.test(f.name)) throw Object.assign(new Error(`unsupported file type ${path.extname(f.name)}`),{code:'invalid_settings'});
      const h = ctx.engines.importer.importFile(f.bytes,f.name,input.settings??null);
      const hash = h.contentHash(); const snapshot = new Uint8Array(h.toSnapshot('dataset',1));
      const source=[{name:f.name,size:f.size,sha256:f.sha256,dataset_hash:hash}];
      const d = ctx.sessions.add(session,{name:path.basename(f.name,path.extname(f.name)),version:1,snapshot,sourceSnapshot:snapshot,rowCount:h.rowCount(),contentHash:hash,sourceHash:hash,source,links:[],steps:[],asOf:new Date().toISOString(),viewSha256:'',recipeSha256:'',settings:{}});
      const summary={dataset_id:d.datasetId,name:d.name,row_count:d.rowCount,content_hash:hash};
      const report={...((h.summary() as any)??{}),source_path:f.resolved}; h.free();
      return metadataEnvelope({session_id:session.sessionId,datasets:[summary],source,import_report:report});
    }}),
    defineTool({ name:'list_datasets', description:toolDescription('list_datasets'), input:inputSchema('list_datasets'), output:outputSchema('list_datasets'), expose:toolExpose('list_datasets'), handler: async (input:any, ctx) => {
      const s=ctx.sessions.get(input.session_id); return metadataEnvelope({datasets:[...s.datasets.values()].map((d)=>({dataset_id:d.datasetId,name:d.name,row_count:d.rowCount,content_hash:d.contentHash}))});
    }}),
    defineTool({ name:'describe_dataset', description:toolDescription('describe_dataset'), input:inputSchema('describe_dataset'), output:outputSchema('describe_dataset'), expose:toolExpose('describe_dataset'), handler: async (input:any, ctx) => {
      const d=ctx.sessions.dataset(input.session_id,input.dataset_id); const fields=snapshotFields(d.sourceSnapshot);
      return metadataEnvelope({dataset_id:d.datasetId,name:d.name,row_count:d.rowCount,content_hash:d.contentHash,fields,links:d.links});
    }}),
    defineTool({ name:'write_dataset', description:toolDescription('write_dataset'), input:inputSchema('write_dataset'), output:outputSchema('write_dataset'), expose:toolExpose('write_dataset'), handler: async (input:any, ctx) => {
      const d=ctx.sessions.dataset(input.session_id,input.dataset_id); const p=await ctx.access.resolve(input.path); const text=csvText(d.snapshot);
      try { await fs.writeFile(p,text,{encoding:'utf8',flag:'wx'}); } catch { throw new ToolError('file_unwritable',`cannot write ${input.path}`); }
      return metadataEnvelope({path:p,bytes_written:Buffer.byteLength(text),sha256:sha256Hex(text)});
    }}),
  ];
}
