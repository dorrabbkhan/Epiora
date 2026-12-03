// Program editor, cleaning dialogs and working-view e2e (v1.1 plan
// Task 16, spec §7.2): the real worker and engine run every command;
// the editor is driven as a keyboard-first textarea. Every new surface
// gets an axe pass here or through the shared a11y spec.
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { FreqResult } from '@engine-types/FreqResult';
import { expectNoA11yViolations } from './helpers/axe';
import { importSample } from './helpers/legacy';

const OSWEGO = readFileSync(
  new URL('../../fixtures/data/oswego.csv', import.meta.url),
  'utf8',
);

interface Seed {
  projectId: string;
  datasetId: string;
}

async function seedOswego(page: Page): Promise<Seed> {
  await page.goto('/');
  return page.evaluate(async (csv) => {
    const api = window.dataApi;
    const project = await api.createProject('Oswego');
    const bytes = new TextEncoder().encode(csv);
    const { sessionId, inspection } = await api.inspectFile(
      'oswego.csv',
      bytes.buffer as ArrayBuffer,
    );
    const result = await api.commitImport(
      sessionId,
      { projectId: project.id, datasetName: 'oswego.csv' },
      inspection.settings,
      false,
      () => {},
    );
    return { projectId: project.id, datasetId: result.datasetId };
  }, OSWEGO);
}

async function openWorkspace(page: Page, seed: Seed): Promise<void> {
  await page.goto(`/p/${seed.projectId}/analysis`);
  await page.bringToFront();
  await expect(page.getByRole('heading', { name: 'Analysis' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Program', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run procedure' })).toBeEnabled();
}

async function openCommandDialog(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Run procedure' }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
  await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible();
}

/** Keyboard activation helper for paths outside the two keyboard-only
 *  regression tests. */
async function pressFocused(target: Locator, key = 'Enter'): Promise<void> {
  await expect(target).toBeEnabled();
  await target.focus();
  await expect(target).toBeFocused();
  await target.page().keyboard.press(key);
}

async function tabTo(page: Page, target: Locator, shift = false, maxTabs = 60): Promise<void> {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab');
    const active = page.locator(':focus').first();
    await expect(active).toBeFocused();
    if (await target.evaluate((el) => document.activeElement === el).catch(() => false)) {
      await expect(target).toBeFocused();
      return;
    }
  }
  throw new Error('keyboard traversal did not reach the target');
}

async function typeKeyboardText(page: Page, text: string): Promise<void> {
  const lines = text.split('\n');
  for (const [index, line] of lines.entries()) {
    if (line !== '') await page.keyboard.type(line);
    if (index < lines.length - 1) await page.keyboard.press('Enter');
  }
}

async function openCommandDialogKeyboard(page: Page, name: string): Promise<void> {
  const runProcedure = page.getByRole('button', { name: 'Run procedure' });
  await tabTo(page, runProcedure);
  await page.keyboard.press('Enter');
  const item = page.getByRole('menuitem', { name, exact: true });
  await expect(item).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('ArrowDown');
    const active = page.locator(':focus').first();
    await expect(active).toBeFocused();
    if (await item.evaluate((el) => document.activeElement === el).catch(() => false)) break;
  }
  await expect(item).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible();
}

async function typeInto(page: Page, label: string, text: string): Promise<void> {
  const field = page.getByLabel(label, { exact: true });
  await expect(field).toBeEnabled();
  await tabTo(page, field);
  await typeKeyboardText(page, text);
}

/** One program run reached and submitted entirely by keyboard traversal. */
async function runEditorKeyboard(page: Page, text: string): Promise<void> {
  const editor = page.getByRole('textbox', { name: 'Program', exact: true });
  await expect(editor).toBeEnabled();
  await tabTo(page, editor);
  await page.keyboard.press('Control+A');
  await typeKeyboardText(page, text);
  const runAll = page.getByRole('button', { name: 'Run all' });
  await expect(runAll).toBeEnabled();
  await tabTo(page, runAll, true, 12);
  await page.keyboard.press('Enter');
}

/** One program run driven entirely by keyboard focus and key presses. */
async function runEditor(page: Page, text: string): Promise<void> {
  const editor = page.getByRole('textbox', { name: 'Program', exact: true });
  await expect(editor).toBeEnabled();
  await editor.focus();
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(text);
  await pressFocused(page.getByRole('button', { name: 'Run all' }));
}

test('run_sample_program_matches_engine', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await expectNoA11yViolations(page, 'analysis workspace with program editor');
  await runEditorKeyboard(page, 'SELECT ILL = 1\nFREQ ILL\n');
  await expect(
    page.getByRole('heading', { name: 'FREQ ILL — oswego.csv v1' }),
  ).toBeVisible();
  await expect(page.getByText('1 recipe step')).toBeVisible();
  // Counted directly from fixtures/data/oswego.csv: ILL = 1 on 46 of
  // its 75 rows. SELECT ILL = 1 therefore leaves one category with a
  // count and total of exactly 46; an unfiltered FREQ would be 29/46
  // over a total of 75 and fail these assertions.
  const runs = await page.evaluate(
    (projectId) => window.dataApi.listRuns(projectId),
    seed.projectId,
  );
  const result = runs.find((run) => run.procedure === 'freq')?.result as FreqResult | undefined;
  const table = result?.tables[0];
  expect(table?.labels).toEqual(['1']);
  expect(table?.categories.map((category) => category.count)).toEqual([46]);
  expect(table?.total).toBe(46);
  expect(table?.missing).toBe(0);
});

test('unsupported_command_warned_in_editor_and_listed', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await runEditor(page, 'GRAPH AGE\nFREQ ILL\n');
  const warnings = page.getByRole('region', { name: 'Program warnings' });
  await expect(warnings).toContainText('GRAPH');
  await expect(warnings).toContainText('v1.4');
  await expect(page.getByText('Unsupported commands: GRAPH')).toBeVisible();
});

test('recode_dialog_writes_command_and_updates_view', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await openCommandDialogKeyboard(page, 'RECODE');
  await expect(page.getByText('Ranges include both ends. ELSE catches only values no rule matched; missing values stay missing, ELSE or not.')).toBeVisible();
  // Keyboard-only path: every field and Apply are reached by focus
  // traversal, asserted focused, then used through key presses only.
  await typeInto(page, 'Source variable', 'AGE');
  await typeInto(page, 'Target variable', 'AGEGRP');
  await typeInto(page, 'Rules', 'LOVALUE - 64 = 1\n65 - HIVALUE = 2\nELSE = 9');
  const apply = page.getByRole('button', { name: 'Apply', exact: true });
  await tabTo(page, apply);
  await page.keyboard.press('Enter');
  const editor = page.getByRole('textbox', { name: 'Program', exact: true });
  await expect(editor).toHaveValue('RECODE AGE TO AGEGRP\nLOVALUE - 64 = 1\n65 - HIVALUE = 2\nELSE = 9\nEND');
  await expect(page.getByText('1 recipe step')).toBeVisible();
});

test('sort_dialog_writes_canonical_commands_and_updates_view', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  const editor = page.getByRole('textbox', { name: 'Program', exact: true });
  const applySort = async (order: string) => {
    await openCommandDialog(page, 'SORT');
    await page.getByLabel('Variables').fill('AGE');
    await page.getByLabel('Order').fill(order);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'SORT', exact: true })).toHaveCount(0);
  };
  await applySort('ascending');
  await expect(editor).toHaveValue('SORT AGE');
  await applySort('descending');
  await expect(editor).toHaveValue('SORT AGE\nSORT AGE DESCENDING');
  await expect(page.getByText('2 recipe steps')).toBeVisible();
});

test('undo_last_step', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await openCommandDialog(page, 'SELECT');
  await expect(page.getByText(/includes missing values/)).toBeVisible();
  await page.getByLabel('Expression').fill('ILL = 1');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByText('1 recipe step')).toBeVisible();
  await page.getByRole('button', { name: 'Undo last step' }).click();
  await expect(page.getByText('0 recipe steps')).toBeVisible();
});

test('session_restored_after_reload', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await runEditor(page, 'DEFINE TEMP NUMERIC PERMANENT\nSELECT ILL = 1\n');
  await expect(page.getByText('2 recipe steps')).toBeVisible();
  const before = await page.evaluate(
    ({ projectId, datasetId }) =>
      window.dataApi.openOrResumeSession(projectId, datasetId, 1),
    seed,
  );
  expect(before.state.steps).toEqual([
    'DEFINE TEMP NUMERIC PERMANENT',
    'SELECT (ILL = 1)',
  ]);
  expect(before.state.viewSha256).toMatch(/^[0-9a-f]{64}$/);
  expect(before.state.recipeSha256).toMatch(/^[0-9a-f]{64}$/);

  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Program', exact: true })).toBeVisible();
  await expect(page.getByText('2 recipe steps')).toBeVisible();
  await expect(page.getByText(/46 rows/)).toBeVisible();
  const after = await page.evaluate(
    ({ projectId, datasetId }) =>
      window.dataApi.openOrResumeSession(projectId, datasetId, 1),
    seed,
  );
  expect(after.state.steps).toEqual(before.state.steps);
  expect(after.state.viewSha256).toBe(before.state.viewSha256);
  expect(after.state.recipeSha256).toBe(before.state.recipeSha256);
});

test('write_saves_new_version', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await openCommandDialog(page, 'SELECT');
  await page.getByLabel('Expression').fill('ILL = 1');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Save as new version' }).click();
  await expect(page.getByText('Saved as version 2.')).toBeVisible();
  const versions = await page.evaluate(
    (id) => window.dataApi.listVersions(id),
    seed.datasetId,
  );
  expect(versions.map((v) => v.version)).toContain(2);
  const writtenPage = await page.evaluate(
    (id) => window.dataApi.getVersionPage(id, 2, 0, 100),
    seed.datasetId,
  );
  expect(writtenPage.total).toBe(46);
});

test('read_switches_the_program_to_another_dataset', async ({ page }) => {
  const seed = await seedOswego(page);
  const other = await page.evaluate(async (projectId) => {
    const api = window.dataApi;
    const bytes = new TextEncoder().encode('ID,ILL\n1,0\n2,0\n');
    const { sessionId, inspection } = await api.inspectFile(
      'other.csv',
      bytes.buffer as ArrayBuffer,
    );
    const result = await api.commitImport(
      sessionId,
      { projectId, datasetName: 'other' },
      inspection.settings,
      false,
      () => {},
    );
    return result;
  }, seed.projectId);
  await openWorkspace(page, seed);
  const bar = page.getByRole('region', { name: 'Working view' });
  await expect(bar).toContainText('oswego.csv v1');
  await runEditor(page, 'READ other\nFREQ ILL\n');
  await expect(page.getByRole('heading', { name: 'FREQ ILL — other v1' })).toBeVisible();
  await expect(bar).toContainText('other v1');
  await expect(bar).not.toContainText('oswego.csv v1');
  const runs = await page.evaluate(
    (projectId) => window.dataApi.listRuns(projectId),
    seed.projectId,
  );
  const run = runs.find((r) => r.procedure === 'freq');
  expect(run?.datasetId).toBe(other.datasetId);
  expect(run?.receipt.dataset?.id).toBe(other.datasetId);
  expect(run?.receipt.dataset?.version).toBe(1);
});

test('tables_stratavar_from_program_maps_to_engine_options', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await runEditor(page, 'TABLES VANILLA ILL STRATAVAR=SEX\n');
  await expect(
    page.getByRole('heading', { name: 'TABLES VANILLA × ILL — oswego.csv v1' }),
  ).toBeVisible();
  const runs = await page.evaluate(
    (projectId) => window.dataApi.listRuns(projectId),
    seed.projectId,
  );
  const run = runs.find((r) => r.procedure === 'tables');
  expect(run?.options).toMatchObject({
    exposure: { name: 'VANILLA' },
    outcome: { name: 'ILL' },
    stratify_by: ['SEX'],
    include_missing: false,
  });
  expect(run?.options).not.toHaveProperty('STRATAVAR');
});

test('labels_codes_toggle', async ({ page }) => {
  const projectId = await importSample(page);
  const datasets = await page.evaluate((id) => window.dataApi.listDatasets(id), projectId);
  const surveillance = datasets.find((d) => d.name === 'Surveillance');
  expect(surveillance).toBeDefined();
  await page.goto(`/p/${projectId}/d/${surveillance!.id}`);
  await expect(page.getByRole('button', { name: 'Codes' })).toBeVisible();
  await expect(page.getByRole('gridcell').first()).toBeVisible();
  expect(await page.getByRole('gridcell').count()).toBeLessThan(800);
  // Row 16 stores APPLING; code 1 maps to it. Scroll it into the virtualised window.
  await page.getByRole('grid', { name: /Surveillance/ }).evaluate((el) => (el.scrollTop = el.scrollHeight));
  const county = page.locator('[role="gridcell"][data-r="16"][data-c="9"]');
  await expect(county).toHaveText('APPLING');
  await page.getByRole('button', { name: 'Codes' }).click();
  await expect(page.getByRole('button', { name: 'Labels' })).toBeVisible();
  await expect(county).toHaveText('1');
  await page.getByRole('button', { name: 'Labels' }).click();
  await expect(county).toHaveText('APPLING');
  await expectNoA11yViolations(page, 'dataset labels/codes toggle');
});

test('linked_datasets_listed_in_data_view', async ({ page }) => {
  const projectId = await importSample(page);
  const datasets = await page.evaluate((id) => window.dataApi.listDatasets(id), projectId);
  const surveillance = datasets.find((d) => d.name === 'Surveillance');
  expect(surveillance).toBeDefined();
  await page.goto(`/p/${projectId}/d/${surveillance!.id}`);
  const links = page.getByRole('region', { name: 'Linked datasets' });
  await expect(links).toContainText('RHepatitis');
  await expect(links).toContainText('RLyme');
  await expect(links).toContainText('RMeningitis');
});

test('syntax_error_marks_line_and_runs_nothing', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await runEditor(page, 'FREQ ILL\nSELECT = =\n');
  const warnings = page.getByRole('region', { name: 'Program warnings' });
  await expect(warnings).toContainText('line 2');
  await expect(
    page.getByRole('heading', { name: 'FREQ ILL — oswego.csv v1' }),
  ).toHaveCount(0);
});

test('summarize_and_runpgm_run_from_editor', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await page.getByLabel('Program name').fill('inner');
  await page.getByRole('textbox', { name: 'Program', exact: true }).fill('FREQ ILL\n');
  await page.getByRole('button', { name: 'Save program' }).click();
  await page.getByRole('textbox', { name: 'Program', exact: true }).fill('');
  await page.getByRole('button', { name: 'inner', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Program', exact: true })).toHaveValue('FREQ ILL\n');
  await runEditor(page, 'RUNPGM inner\nSUMMARIZE n::Count() TO summary\n');
  await expect(
    page.getByRole('heading', { name: 'FREQ ILL — oswego.csv v1' }),
  ).toBeVisible();
  await expect(page.getByText('1 recipe step')).toBeVisible();
});

test('assumption_notes_in_cleaning_dialogs', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  const expectations: [string, RegExp][] = [
    ['SELECT', /includes missing values/],
    ['SORT', /missing values sort first/i],
    ['DEFINE', /zero-filled/],
    ['ASSIGN', /literal value is uppercased/i],
    ['MERGE', /last source row wins/],
    ['DELETE', /cannot be undone/],
  ];
  for (const [command, note] of expectations) {
    await openCommandDialog(page, command);
    await expect(page.getByRole('dialog', { name: command, exact: true })).toContainText(note);
    await page.getByRole('button', { name: 'Cancel' }).click();
  }
});
