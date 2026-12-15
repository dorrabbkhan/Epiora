import { startServer } from '@epiora-placeholder/mcp';

export async function mcpCommand(args: { allow: string[]; allowRows: boolean }): Promise<void> {
  await startServer({ allow: args.allow, allowRows: args.allowRows });
}
