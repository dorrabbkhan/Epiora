import { defineTool, type Tool } from '../define.ts';
import { metadataEnvelope, validationLinks } from '../envelope.ts';
import { inputSchema, outputSchema } from '../schema.ts';
import { readAllowed } from '../fileio.ts';
import { receiptSha256, canonicalJson } from '../canonical.ts';
import { ToolError } from '../errors.ts';
import { runProcedure } from '../analysis.ts';
import { randomUUID } from 'node:crypto';

function mismatch(check:string): never { throw new ToolError('receipt_mismatch',`receipt mismatch: ${check}`); }
export function reproduceTools(): Tool[] {
  return [defineTool({name:'reproduce',description:'Re-run a file-source receipt against explicitly named files and verify exact equality.',input:inputSchema('reproduce'),output:outputSchema('reproduce'),expose:['local','cli'],handler:async(input:any,ctx)=>{
    const receipt=input.receipt; if (receiptSha256(receipt)!==receipt.receipt_sha256) mismatch('seal');
    const edges=receipt.source as any[]; const checked=[] as any[];
    const imports=new Map<string,any>();
    for (const edge of edges) {
      if (checked.some((x)=>x.name===edge.name&&x.sha256===edge.sha256&&x.size===edge.size)) continue;
      const supplied=(input.files as any[]).find((f)=>f.name===edge.name); if (!supplied) mismatch('missing file');
      const f=await readAllowed(ctx.access,supplied.path);
      if (f.name!==edge.name||f.size!==edge.size||f.sha256!==edge.sha256) mismatch(`source ${edge.name}`);
      const h=ctx.engines.importer.importFile(f.bytes,f.name,null); if (h.contentHash()!==edge.dataset_hash) { h.free(); mismatch('dataset_hash'); }
      imports.set(edge.dataset_hash,{h,snapshot:new Uint8Array(h.toSnapshot('dataset',1))}); checked.push({name:f.name,size:f.size,sha256:f.sha256,dataset_hash:edge.dataset_hash});
    }
    const dsHash=receipt.working_view?.source?.sha256??receipt.dataset.sha256; const got=imports.get(dsHash); if (!got) mismatch('dataset source');
    let viewBytes=got.snapshot;
    if (receipt.working_view) {
      const replayed=ctx.engines.lang.replay(got.snapshot,{},receipt.working_view.recipe_text,[]);
      if (replayed.recipeSha256!==receipt.working_view.recipe_sha256) mismatch('recipe replay');
      if (replayed.viewSha256!==receipt.working_view.view_sha256) mismatch('recipe replay');
      viewBytes=new Uint8Array(replayed.view);
    }
    const d={datasetId:randomUUID(),name:'reproduce',version:receipt.dataset.version??1,snapshot:viewBytes,sourceSnapshot:viewBytes,rowCount:got.h.rowCount(),contentHash:receipt.dataset.sha256,sourceHash:dsHash,source:edges,links:[],steps:receipt.working_view?['__replayed__']:[],asOf:new Date().toISOString(),viewSha256:receipt.working_view?.view_sha256??'',recipeSha256:receipt.working_view?.recipe_sha256??'',settings:{}};
    const {out}=runProcedure(ctx.engines,d,receipt.procedure,receipt.options,receipt.timestamp);
    if (canonicalJson(out.result)!==canonicalJson(input.result)) mismatch('result');
    for (const x of imports.values()) x.h.free();
    const env=metadataEnvelope({status:'match',receipt_sha256:receipt.receipt_sha256,checked_files:checked}); env.validation=validationLinks(receipt); return env;
  }})];
}
