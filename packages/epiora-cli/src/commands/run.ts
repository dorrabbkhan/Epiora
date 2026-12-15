import { promises as fs } from 'node:fs';
import { allowPrjCompanion, ToolError } from '@epiora-placeholder/tools';
import type { Tool, ToolContext } from '@epiora-placeholder/tools';

function named(tools: Tool[], name: string): Tool {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw Object.assign(new Error(`CLI tool surface does not expose ${name}`), { code: 'internal_error' });
  return tool;
}

async function programText(pathname: string, ctx: ToolContext): Promise<string> {
  const resolved = await ctx.access.resolve(pathname);
  try {
    return await fs.readFile(resolved, 'utf8');
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === 'ENOENT';
    throw new ToolError(missing ? 'file_not_found' : 'file_unreadable', `cannot read program ${pathname}`);
  }
}

export async function runCommand(
  args: { program: string; data: string },
  ctx: ToolContext,
  tools: Tool[],
): Promise<unknown> {
  const commands = await programText(args.program, ctx);
  await allowPrjCompanion(args.data, ctx.access);
  const opened = await named(tools, 'open_file').handler({ path: args.data }, ctx) as any;
  const dataset = opened.result.datasets[0];
  if (!dataset) throw Object.assign(new Error(`${args.data} contains no dataset`), { code: 'invalid_options' });
  return named(tools, 'run_commands').handler({
    session_id: opened.result.session_id,
    dataset_id: dataset.dataset_id,
    commands,
  }, ctx);
}
