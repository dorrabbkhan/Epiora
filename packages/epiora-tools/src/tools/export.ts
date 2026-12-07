import { defineTool, type Tool } from '../define.ts';
import { metadataEnvelope } from '../envelope.ts';
import { inputSchema, outputSchema, toolDescription, toolExpose } from '../schema.ts';
import { materialize } from '../analysis.ts';

export function exportTools(): Tool[] {
  return [defineTool({name:'export_r',description:toolDescription('export_r'),input:inputSchema('export_r'),output:outputSchema('export_r'),expose:toolExpose('export_r'),handler:async(input:any,ctx)=>{
    const r=input.receipt;
    if (r.receipt_version===3) {
      const out=ctx.engines.core.exportRCalc(r.calculator.id,r.options,r.receipt_sha256); return metadataEnvelope({r_script:out.script});
    }
    if (!input.session_id || !input.dataset_id) throw Object.assign(new Error('dataset receipts need session_id and dataset_id'),{code:'invalid_options'});
    const d=ctx.sessions.dataset(input.session_id,input.dataset_id); const bytes=await materialize(ctx.engines,d);
    const out=ctx.engines.core.exportR(d.datasetId,d.version,bytes,r.working_view??null,r.procedure,r.options,r.receipt_sha256);
    return metadataEnvelope({r_script:out.script});
  }})];
}
