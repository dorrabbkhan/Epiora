import { allowPrjCompanion } from '@epiora-placeholder/tools';
import type { Tool, ToolContext } from '@epiora-placeholder/tools';

export async function openCommand(args: { path: string }, ctx: ToolContext, tools: Tool[]): Promise<unknown> {
  const tool = tools.find((t) => t.name === 'open_file');
  if (!tool) throw Object.assign(new Error('CLI tool surface does not expose open_file'), { code: 'internal_error' });
  await allowPrjCompanion(args.path, ctx.access);
  return tool.handler({ path: args.path }, ctx);
}
