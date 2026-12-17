import { defineTool, type Tool } from '../define.ts';
import { inputSchema, outputSchema, toolDescription, toolExpose } from '../schema.ts';
import { modelSpecFromInput, runModel } from './regress.ts';

export function logisticTool(): Tool {
  return defineTool({
    name: 'logistic',
    description: toolDescription('logistic'),
    input: inputSchema('logistic'),
    output: outputSchema('logistic'),
    expose: toolExpose('logistic'),
    handler: async (input: any, ctx) => {
      const d = ctx.sessions.dataset(input.session_id, input.dataset_id);
      return runModel(ctx, d, 'logistic', modelSpecFromInput(input, 'logistic'));
    },
  });
}
