import { defineTool, type Tool } from '../define.ts';
import { metadataEnvelope, validationLinks } from '../envelope.ts';
import { inputSchema, outputSchema, toolDescription, toolExpose } from '../schema.ts';
import { readAllowed } from '../fileio.ts';
import { canonicalJson, sha256Hex } from '../canonical.ts';
import { ToolError } from '../errors.ts';
import { runProcedure } from '../analysis.ts';
import { executeModel, type ModelProcedure } from './regress.ts';
import { openLegacyFiles, type LegacyInputFile } from '../legacy-open.ts';
import { inferMapBridge, scalarLinks, type BridgeWasm } from '../bridge-open.ts';
import { SessionStore, type DatasetEntry, type SourceEdge } from '../session.ts';
import { randomUUID } from 'node:crypto';

function mismatch(check:string): never { throw new ToolError('receipt_mismatch',`receipt mismatch: ${check}`); }
function fileKey(x:{name:string;size:number;sha256:string}): string { return `${x.name}\0${x.size}\0${x.sha256}`; }
function isLegacyName(name:string): boolean { return /\.(prj|mdb|accdb|db)$/i.test(name); }

/** A bridge receipt shapes every dataset from exactly two physical
 *  files. The first edge is the export (`path` in open_file); the other
 *  identity is the XLSForm/REDCap companion. Per-dataset pairs — not
 *  the caller's file array order — are the deterministic pairing rule. */
function bridgeRoles(edges: SourceEdge[]): { dataKey: string; companionKey: string } | null {
  const keys = [...new Set(edges.map((edge) => fileKey(edge)))];
  if (keys.length !== 2) return null;
  const dataKey = fileKey(edges[0]!);
  const companionKey = keys.find((key) => key !== dataKey);
  if (companionKey === undefined) return null;
  const filesByDataset = new Map<string, Set<string>>();
  for (const edge of edges) {
    const key = fileKey(edge);
    if (!filesByDataset.has(edge.dataset_hash)) filesByDataset.set(edge.dataset_hash, new Set());
    filesByDataset.get(edge.dataset_hash)!.add(key);
  }
  for (const files of filesByDataset.values()) if (files.size !== 2) return null;
  return { dataKey, companionKey };
}

export function reproduceTools(): Tool[] {
  return [defineTool({name:'reproduce',description:toolDescription('reproduce'),input:inputSchema('reproduce'),output:outputSchema('reproduce'),expose:toolExpose('reproduce'),handler:async(input:any,ctx)=>{
    const receipt=input.receipt;
    if (ctx.engines.core.receiptV5Sha256(receipt)!==receipt.receipt_sha256) mismatch('seal');
    const edges=receipt.source as SourceEdge[];
    if (!Array.isArray(edges)||edges.length===0) mismatch('source');

    // Read every supplied file once, then pair by the exact identity
    // triple. Repeated edges with different dataset hashes share the
    // physical file but every hash is verified independently below.
    const supplied=new Map<string,{name:string;size:number;sha256:string;resolved:string;bytes:Uint8Array}>();
    for (const row of input.files as Array<{name:string;path:string}>) {
      const f=await readAllowed(ctx.access,row.path);
      if (f.name!==row.name) mismatch(`supplied file name ${row.name}`);
      supplied.set(fileKey(f),{...f});
    }
    const edgeFiles=new Map<string,SourceEdge[]>();
    for (const e of edges) {
      const k=fileKey(e);
      if (!edgeFiles.has(k)) edgeFiles.set(k,[]);
      edgeFiles.get(k)!.push(e);
    }
    for (const [k,list] of edgeFiles) if (!supplied.has(k)) mismatch(`missing file ${list[0]!.name}`);
    for (const k of supplied.keys()) if (!edgeFiles.has(k)) mismatch('unmatched file');

    const files=[...edgeFiles.keys()].map((k)=>{
      const f=supplied.get(k)!;
      return {name:f.name,bytes:f.bytes,size:f.size,sha256:f.sha256,resolved:f.resolved} satisfies LegacyInputFile;
    });
    const imported=new Map<string,{snapshot:Uint8Array;rowCount:number;name:string;links:unknown[]}>();
    const bridge=bridgeRoles(edges);
    if (files.some((f)=>isLegacyName(f.name))) {
      const scratch=new SessionStore().create();
      const opened=await openLegacyFiles(ctx,files,scratch);
      for (const d of opened.datasets) imported.set(d.contentHash,{snapshot:d.sourceSnapshot,rowCount:d.rowCount,name:d.name,links:d.links});
    } else if (bridge!==null) {
      const data=supplied.get(bridge.dataKey)!;
      const companion=supplied.get(bridge.companionKey)!;
      const inferred=inferMapBridge(ctx.engines.bridge as BridgeWasm,data,companion);
      const links=scalarLinks(inferred.mapped.links);
      for (const dataset of inferred.mapped.datasets) {
        imported.set(dataset.content_hash,{
          snapshot:new Uint8Array(dataset.snapshot),
          rowCount:dataset.rows,
          name:dataset.name,
          links,
        });
      }
    } else {
      for (const f of files) {
        const h=ctx.engines.importer.importFile(f.bytes,f.name,null);
        imported.set(h.contentHash(),{snapshot:new Uint8Array(h.toSnapshot('dataset',1)),rowCount:h.rowCount(),name:f.name.replace(/\.[^.]+$/,''),links:[]});
        h.free();
      }
    }

    // Every distinct file→dataset edge must be accounted for after the
    // format-correct re-import. Repeating a file identity never skips a
    // different dataset hash.
    for (const e of edges) if (!imported.has(e.dataset_hash)) mismatch(`dataset_hash ${e.name}`);

    const sourceHash=receipt.working_view?.source?.sha256??receipt.dataset.sha256;
    const source=imported.get(sourceHash);
    if (!source) mismatch('dataset source');
    let viewBytes=source.snapshot;
    let rowCount=source.rowCount;
    if (receipt.working_view) {
      const linked:Record<string,Uint8Array>={};
      for (const [hash,d] of imported) if (hash!==sourceHash) linked[d.name]=d.snapshot;
      const replayed=ctx.engines.lang.replay(source.snapshot,linked,receipt.working_view.recipe_text,source.links??[]);
      if (replayed.recipeSha256!==receipt.working_view.recipe_sha256) mismatch('recipe replay');
      if (replayed.viewSha256!==receipt.working_view.view_sha256) mismatch('recipe replay');
      viewBytes=new Uint8Array(replayed.view);
      rowCount=replayed.rowCount??source.rowCount;
    }
    const d:DatasetEntry={datasetId:randomUUID(),name:'reproduce',version:receipt.dataset.version??1,snapshot:viewBytes,sourceSnapshot:source.snapshot,rowCount,contentHash:receipt.dataset.sha256,sourceHash,source:edges,links:source.links??[],steps:receipt.working_view?['__replayed__']:[],asOf:new Date().toISOString(),viewSha256:receipt.working_view?.view_sha256??'',recipeSha256:receipt.working_view?.recipe_sha256??'',settings:{}};
    let result: unknown;
    if (receipt.procedure==='regress'||receipt.procedure==='logistic') {
      const procedure=receipt.procedure as ModelProcedure;
      const engineCtx={
        timestamp:receipt.timestamp,
        project:receipt.project??null,
        working_view:receipt.working_view??null,
        dataset:{id:receipt.dataset.id,version:receipt.dataset.version},
      };
      result=executeModel(ctx.engines,viewBytes,procedure,receipt.options,engineCtx).result;
    } else {
      result=runProcedure(ctx.engines,d,receipt.procedure,receipt.options,receipt.timestamp).out.result;
    }
    if (canonicalJson(result)!==canonicalJson(input.result)) mismatch('result');
    const checked=[] as SourceEdge[];
    for (const e of edges) if (!checked.some((x)=>fileKey(x)===fileKey(e)&&x.dataset_hash===e.dataset_hash)) checked.push(e);
    const env=metadataEnvelope({status:'match',receipt_sha256:receipt.receipt_sha256,checked_files:checked});
    env.receipt=receipt;
    env.validation=validationLinks(receipt);
    return env;
  }})];
}
