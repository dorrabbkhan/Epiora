import { defineTool, type Tool } from '../define.ts';
import { envelope, metadataEnvelope } from '../envelope.ts';
import { inputSchema, outputSchema, toolDescription, toolExpose } from '../schema.ts';
import { GUIDE, GUIDE_ROOT, isLeaf, type GuideQuestion } from '../guide.ts';
import { explainCalculator } from '../analysis.ts';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';


const CALC_TITLES: Record<string,string> = {
  proportion:'Proportion',two_by_two:'Two by two table',two_by_n:'Two by N table (Epi Info)',r_by_c:'R×C table',dose_response:'Dose-response — chi-square for trend',matched_case_control:'Matched case-control',screening:'Screening test',smr:'Standardized mortality ratio',binomial:'Binomial — proportion vs. standard',poisson:'Poisson — rare event vs. standard',rate_one:'One rate',rate_compare:'Compare two rates',mean_ci:'Mean CI',median_ci:'Median / percentile CI',t_test_summary:'t test (summary data)',anova_summary:'ANOVA (summary data)',ss_proportion:'Sample size — proportion / population survey',ss_unmatched_cc:'Sample size — unmatched case-control',ss_cohort:'Sample size — cohort / cross-sectional / RCT',ss_mean_difference:'Sample size — mean difference',power_unmatched_cc:'Power — unmatched case-control',power_cohort:'Power — cohort / cross-sectional / RCT',power_mean_difference:'Power — mean difference',random_numbers:'Random numbers'
};
function title(id:string): string { return CALC_TITLES[id] ?? id.replaceAll('_',' ').replace(/^./,(c)=>c.toUpperCase()); }


interface InventoryText { source: string; differences: string }
const inventoryCache = new Map<string, InventoryText>();
function inventory(id: string): InventoryText {
  let hit = inventoryCache.get(id);
  if (hit) return hit;
  // Source tree and published package: the first two candidates. The
  // hosted function bundle inlines this file into the single-file
  // entry, where import.meta.url is the bundle under `netlify/functions/`
  // (or `app/netlify/functions/`) and the document ships at the zip
  // root; `process.cwd()` is the zip root there. First hit wins.
  const candidates = [
    fileURLToPath(new URL('../../resources/docs/v1.0-calculators.md', import.meta.url)),
    fileURLToPath(new URL('../../../../docs/v1.0-calculators.md', import.meta.url)),
    fileURLToPath(new URL('../../../docs/v1.0-calculators.md', import.meta.url)),
    fileURLToPath(new URL('../../docs/v1.0-calculators.md', import.meta.url)),
    `${process.cwd()}/docs/v1.0-calculators.md`,
  ];
  const file = candidates.find((c) => existsSync(c)) ?? candidates[0]!;
  const text = readFileSync(file, 'utf8');
  const section = text.split(new RegExp(`^## ${id}\\s`, 'm'))[1]?.split(/^## /m)[0] ?? '';
  const source = /^- Sources:\s*(.+)$/m.exec(section)?.[1]?.trim() ?? '';
  const differences = /^- Method differences:\s*(.+)$/m.exec(section)?.[1]?.trim() ?? '';
  hit = { source, differences };
  inventoryCache.set(id, hit);
  return hit;
}
function referencesFor(c: any): string[] {
  const inv = inventory(c.id);
  return [...new Set([inv.source, ...(c.outputs ?? []).map((o: any) => String(o.method ?? ''))].filter((x) => x !== ''))];
}
function assumptionsFor(c: any): string[] {
  const inv = inventory(c.id);
  const out = [];
  if (inv.differences) out.push(inv.differences);
  if ((c.groups ?? []).length > 0) out.push(`Exactly one input in each declared one-of group must be supplied: ${(c.groups as any[]).map((g) => g.members.join(' / ')).join('; ')}.`);
  return out;
}


export function calculatorTools(): Tool[] {
  return [
    defineTool({ name:'list_calculators', description:toolDescription('list_calculators'), input:inputSchema('list_calculators'), output:outputSchema('list_calculators'), expose:toolExpose('list_calculators'), handler: async (input:any, ctx) => {
      const rows = ctx.engines.core.calcRegistry() as any[];
      const kw = input.keyword?.toLowerCase(); const out = rows.filter((c)=> (!kw || `${c.id} ${c.title} ${c.summary??''}`.toLowerCase().includes(kw)) && (!input.family || c.family===input.family)).map((c)=>({id:c.id,family:c.family,title:title(c.id),...(c.summary?{summary:c.summary}:{})}));
      return metadataEnvelope({calculators:out});
    }}),
    defineTool({ name:'describe_calculator', description:toolDescription('describe_calculator'), input:inputSchema('describe_calculator'), output:outputSchema('describe_calculator'), expose:toolExpose('describe_calculator'), handler: async (input:any, ctx) => {
      const c = (ctx.engines.core.calcRegistry() as any[]).find((x)=>x.id===input.id);
      if (!c) { const e=new Error(`unknown calculator ${input.id}`) as any; e.code='calc_unknown'; throw e; }
      return metadataEnvelope({id:c.id,family:c.family,title:title(c.id),...(c.description?{description:c.description}:{}) ,inputs:c.inputs??[],groups:c.groups??[],outputs:c.outputs??[],assumptions:assumptionsFor(c),references:referencesFor(c)});
    }}),
    defineTool({ name:'run_calculator', description:toolDescription('run_calculator'), input:inputSchema('run_calculator'), output:outputSchema('run_calculator'), expose:toolExpose('run_calculator'), handler: async (input:any, ctx) => {
      const out = ctx.engines.core.calcRun(input.id,input.inputs,{timestamp:new Date().toISOString(),project:null,working_view:null});
      let rScript: string|undefined;
      try { rScript = ctx.engines.core.exportRCalc(input.id,out.receipt.calculator?.inputs??input.inputs,out.receipt.receipt_sha256).script; }
      catch (e) { if ((e as {code?:string}).code !== 'export_not_available') throw e; }
      return envelope(out.result,out.receipt,explainCalculator(ctx.engines,input.id,input.inputs,out.receipt),out.notes??[],rScript);
    }}),
    defineTool({ name:'which_calculator', description:toolDescription('which_calculator'), input:inputSchema('which_calculator'), output:outputSchema('which_calculator'), expose:toolExpose('which_calculator'), handler: async (input:any) => {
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
