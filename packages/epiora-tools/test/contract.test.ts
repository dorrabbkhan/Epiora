import test from 'node:test';
import assert from 'node:assert/strict';
import { allTools, toolsFor } from '../src/index.ts';

test('tool_surface_names_and_exposure', () => {
  const names = allTools().map((t) => t.name);
  for (const name of ['list_calculators','describe_calculator','run_calculator','which_calculator','open_file','list_datasets','describe_dataset','run_commands','freq','tables','means','write_dataset','export_r','reproduce']) assert.ok(names.includes(name));
  assert.deepEqual(toolsFor('hosted').map((t) => t.name).sort(), ['describe_calculator','list_calculators','run_calculator','which_calculator']);
});

test('explain_templates_output_unchanged', async () => {
  const shared = await import('../../epiora-explain/src/index.ts');
  assert.equal(shared.TEMPLATES.proportion!.compute({ x: 3, n: 10 }), 0.3);
  assert.ok(shared.TEMPLATES.proportion!.words.includes('divided'));
});
