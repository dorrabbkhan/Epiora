import { defineTool, type Tool } from '../define.ts';
import { envelope } from '../envelope.ts';
import { inputSchema, outputSchema } from '../schema.ts';
import { explainFor, runProcedure } from '../analysis.ts';
import { isRowLevelResult } from '../rows.ts';
import { ToolError } from '../errors.ts';

function guarded(procedure:string,result:unknown,allowRows:boolean): void {
  if (!allowRows && isRowLevelResult(procedure,result)) throw new ToolError('rows_not_allowed','row-level output is refused unless the server starts with --allow-rows');
}
export function analysisTools(): Tool[] {
  const make=(name:'freq'|'tables'|'means',options:(i:any)=>unknown)=>defineTool({name,description:`Run ${name.toUpperCase()} on an open dataset; numbers pass through unchanged.`,input:inputSchema(name),output:outputSchema(name),expose:['local','cli'],handler:async(input:any,ctx)=>{
    const d=ctx.sessions.dataset(input.session_id,input.dataset_id); const {out,receipt}=runProcedure(ctx.engines,d,name,options(input)); guarded(name,out.result,ctx.allowRows);
    return envelope(out.result,receipt,explainFor(ctx.engines,d,name,options(input),receipt),out.notes??[]);
  }});
  return [
    make('freq',(i)=>({variables:i.variables,stratify_by:i.stratify_by??null,include_missing:i.include_missing??false,ci_method:i.ci_method??'clopper_pearson'})),
    make('tables',(i)=>({exposure:i.exposure,outcome:i.outcome,stratify_by:i.stratify_by??[],include_missing:i.include_missing??false})),
    make('means',(i)=>({variable:i.variable,group_by:i.group_by??null,include_missing:i.include_missing??false})),
  ];
}
