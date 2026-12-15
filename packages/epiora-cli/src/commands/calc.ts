import type { Tool, ToolContext } from '@epiora-placeholder/tools';

function named(tools: Tool[], name: string): Tool {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw Object.assign(new Error(`CLI tool surface does not expose ${name}`), { code: 'internal_error' });
  return tool;
}

export async function calcCommand(
  args: { id: string; inputs: Record<string, unknown> },
  ctx: ToolContext,
  tools: Tool[],
): Promise<unknown> {
  return named(tools, 'run_calculator').handler({ id: args.id, inputs: args.inputs }, ctx);
}
