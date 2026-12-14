import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allTools, toolsFor } from '../src/index.ts';
import { renderExplanation } from '../src/explain-render.ts';

test('tool_surface_names_and_exposure', () => {
  const names = allTools().map((t) => t.name);
  for (const name of ['list_calculators','describe_calculator','run_calculator','which_calculator','open_file','list_datasets','describe_dataset','run_commands','freq','tables','means','write_dataset','export_r','reproduce']) assert.ok(names.includes(name));
  assert.deepEqual(toolsFor('hosted').map((t) => t.name).sort(), ['describe_calculator','list_calculators','run_calculator','which_calculator']);
});

test('explain_templates_output_unchanged', async () => {
  const shared = await import('../../epiora-explain/src/index.ts');
  const snapshotPath = fileURLToPath(new URL('../../epiora-mcp/test/explain-templates.snapshot.json', import.meta.url));
  const expected = JSON.parse(readFileSync(snapshotPath, 'utf8')) as Record<string, string>;
  const ids = Object.keys(shared.TEMPLATES).sort();
  assert.deepEqual(ids, Object.keys(expected).sort());
  for (const id of ids) {
    const actual = renderExplanation({
      statistic: 'snapshot.statistic',
      kind: 'closed_form',
      steps: [{ formula: id, values: { a: 1, b: 2, n: 10 }, result: 0.5 }],
    });
    assert.equal(actual, expected[id], id);
  }
});
