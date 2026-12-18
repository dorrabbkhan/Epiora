export { defineTool } from './define.ts';
export type { Tool, ToolContext, EntryPoint, JsonSchema } from './define.ts';
export type { Envelope } from './envelope.ts';
export { AccessPolicy } from './access.ts';
export { allowPrjCompanion } from './prj-companion.ts';
export { SessionStore } from './session.ts';
export { engines } from './engines.ts';
export { ToolError } from './errors.ts';
export { canonicalJson, sha256Hex } from './canonical.ts';
import type { Tool } from './define.ts';
import { calculatorTools } from './tools/calculators.ts';
import { datasetTools } from './tools/datasets.ts';
import { analysisTools } from './tools/analysis.ts';
import { regressTool } from './tools/regress.ts';
import { logisticTool } from './tools/logistic.ts';
import { commandsTool } from './tools/commands.ts';
import { exportTools } from './tools/export.ts';
import { reproduceTools } from './tools/reproduce.ts';

export function allTools(): Tool[] {
  return [...calculatorTools(),...datasetTools(),commandsTool(),...analysisTools(),regressTool(),logisticTool(),...exportTools(),...reproduceTools()];
}
export function toolsFor(entry:'local'|'cli'|'hosted'): Tool[] {
  return allTools().filter((t)=>t.expose.includes(entry));
}
