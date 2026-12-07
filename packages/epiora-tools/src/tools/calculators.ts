import { defineTool, type Tool } from '../define.ts';
import { envelope, metadataEnvelope } from '../envelope.ts';
import { inputSchema, outputSchema } from '../schema.ts';
import { GUIDE, GUIDE_ROOT, isLeaf, type GuideQuestion } from '../guide.ts';
import { explainCalculator } from '../analysis.ts';


const CALC_TITLES: Record<string,string> = {
  proportion:'Proportion',two_by_two:'Two by two table',two_by_n:'Two by N table (Epi Info)',r_by_c:'R×C table',dose_response:'Dose-response — chi-square for trend',matched_case_control:'Matched case-control',screening:'Screening test',smr:'Standardized mortality ratio',binomial:'Binomial — proportion vs. standard',poisson:'Poisson — rare event vs. standard',rate_one:'One rate',rate_compare:'Compare two rates',mean_ci:'Mean CI',median_ci:'Median / percentile CI',t_test_summary:'t test (summary data)',anova_summary:'ANOVA (summary data)',ss_proportion:'Sample size — proportion / population survey',ss_unmatched_cc:'Sample size — unmatched case-control',ss_cohort:'Sample size — cohort / cross-sectional / RCT',ss_mean_difference:'Sample size — mean difference',power_unmatched_cc:'Power — unmatched case-control',power_cohort:'Power — cohort / cross-sectional / RCT',power_mean_difference:'Power — mean difference',random_numbers:'Random numbers'
};
function title(id:string): string { return CALC_TITLES[id] ?? id.replaceAll('_',' ').replace(/^./,(c)=>c.toUpperCase()); }

const desc = 'When answering, quote numbers only from the envelope result field.';

export function calculatorTools(): Tool[] {
  return [
    defineTool({ name:'list_calculators', description:`Search Epiora's validated calculator registry. ${desc}`, input:inputSchema('list_calculators'), output:outputSchema('list_calculators'), expose:['local','cli','hosted'], handler: async (input:any, ctx) => {
      const rows = ctx.engines.core.calcRegistry() as any[];
      const kw = input.keyword?.toLowerCase(); const out = rows.filter((c)=> (!kw || `${c.id} ${c.title} ${c.summary??''}`.toLowerCase().includes(kw)) && (!input.family || c.family===input.family)).map((c)=>({id:c.id,family:c.family,title:title(c.id),...(c.summary?{summary:c.summary}:{})}));
      return metadataEnvelope({calculators:out});
    }}),
    defineTool({ name:'describe_calculator', description:`Describe one Epiora calculator. ${desc}`, input:inputSchema('describe_calculator'), output:outputSchema('describe_calculator'), expose:['local','cli','hosted'], handler: async (input:any, ctx) => {
      const c = (ctx.engines.core.calcRegistry() as any[]).find((x)=>x.id===input.id);
      if (!c) { const e=new Error(`unknown calculator ${input.id}`) as any; e.code='calc_unknown'; throw e; }
      return metadataEnvelope({id:c.id,family:c.family,title:title(c.id),...(c.description?{description:c.description}:{}) ,inputs:c.inputs??[],groups:c.groups??[],outputs:c.outputs??[],assumptions:c.assumptions??[],references:c.references??[]});
    }}),
    defineTool({ name:'run_calculator', description:`Run one validated Epiora calculator. ${desc}`, input:inputSchema('run_calculator'), output:outputSchema('run_calculator'), expose:['local','cli','hosted'], handler: async (input:any, ctx) => {
      const out = ctx.engines.core.calcRun(input.id,input.inputs,{timestamp:new Date().toISOString(),project:null,working_view:null});
      return envelope(out.result,out.receipt,explainCalculator(ctx.engines,input.id,input.inputs,out.receipt),out.notes??[]);
    }}),
    defineTool({ name:'which_calculator', description:'Guide the user to the right calculator through structured questions.', input:inputSchema('which_calculator'), output:outputSchema('which_calculator'), expose:['local','cli','hosted'], handler: async (input:any) => {
      let id: string = GUIDE_ROOT;
      for (const letter of input.answers ?? []) {
        const node = GUIDE[id]; if (!node || isLeaf(node)) throw Object.assign(new Error('invalid guide answer path'),{code:'invalid_options'});
        const idx = letter.charCodeAt(0)-97; const opt = (node as GuideQuestion).options[idx]; if (!opt) throw Object.assign(new Error('invalid guide answer letter'),{code:'invalid_options'});
        id = opt.next;
      }
      const node = GUIDE[id]; if (!node) throw Object.assign(new Error('invalid guide answer path'),{code:'invalid_options'});
      const result = isLeaf(node) ? {kind:'recommendation',id:node.id,calculator:(node as any).calculator,...(node as any).prefill?{prefill:(node as any).prefill}:{}} : {kind:'question',id:node.id,question:(node as GuideQuestion).question,why:(node as GuideQuestion).why,options:(node as GuideQuestion).options.map((o,i)=>({letter:String.fromCharCode(97+i),label:o.label,next:o.next}))};
      return metadataEnvelope(result as any);
    }}),
  ];
}
