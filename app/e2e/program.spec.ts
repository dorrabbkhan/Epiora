// Program editor, cleaning dialogs and working-view e2e (v1.1 plan
// Task 16, spec §7.2): the real worker and engine run every command;
// the editor is driven as a keyboard-first textarea. Every new surface
// gets an axe pass here or through the shared a11y spec.
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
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
  await expect(page.getByRole('heading', { name: 'Analysis' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Program', exact: true })).toBeVisible();
}

async function openCommandDialog(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Run procedure' }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
  await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible();
}

/** Keyboard activation helper: explicit focus, a visible focus
 *  assertion, then Enter — no pointer input anywhere in the path. */
async function pressFocused(target: Locator, key = 'Enter'): Promise<void> {
  await expect(target).toBeEnabled();
  await target.focus();
  await expect(target).toBeFocused();
  await target.page().keyboard.press(key);
}

async function openCommandDialogKeyboard(page: Page, name: string): Promise<void> {
  await pressFocused(page.getByRole('button', { name: 'Run procedure' }));
  const item = page.getByRole('menuitem', { name, exact: true });
  await expect(item).toBeVisible();
  await pressFocused(item);
  await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible();
}

async function typeInto(page: Page, label: string, text: string): Promise<void> {
  const field = page.getByLabel(label, { exact: true });
  await expect(field).toBeEnabled();
  await field.focus();
  await expect(field).toBeFocused();
  await page.keyboard.type(text);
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
  await runEditor(page, 'SELECT ILL = 1\nFREQ ILL\n');
  await expect(
    page.getByRole('heading', { name: 'FREQ ILL — oswego.csv v1' }),
  ).toBeVisible();
  await expect(page.getByText('1 recipe step')).toBeVisible();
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
  await expect(page.getByText('Ranges include both ends.')).toBeVisible();
  // Keyboard-only path: every field and Apply are focused explicitly,
  // assert focus is visible to the driver, then use key presses only.
  await typeInto(page, 'Source variable', 'AGE');
  await typeInto(page, 'Target variable', 'AGEGRP');
  await typeInto(page, 'Rules', 'LOVALUE - 64 = 1\n65 - HIVALUE = 2');
  await pressFocused(page.getByRole('button', { name: 'Apply', exact: true }));
  const editor = page.getByRole('textbox', { name: 'Program', exact: true });
  await expect(editor).toHaveValue(/RECODE AGE TO AGEGRP/);
  await expect(page.getByText('1 recipe step')).toBeVisible();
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

test('read_is_reported_unsupported_not_a_noop', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  await runEditor(page, 'READ oswego\nFREQ ILL\n');
  const warnings = page.getByRole('region', { name: 'Program warnings' });
  await expect(warnings).toContainText('READ is not supported in the Analysis workspace');
  await expect(page.getByText(/Unsupported commands:.*READ/)).toBeVisible();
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
  const oswego = datasets.find((d) => d.name === 'Oswego');
  expect(oswego).toBeDefined();
  await page.goto(`/p/${projectId}/d/${oswego!.id}`);
  await expect(page.getByRole('button', { name: 'Codes' })).toBeVisible();
  await expect(page.getByRole('gridcell').first()).toBeVisible();
  await page.getByRole('button', { name: 'Codes' }).click();
  await expect(page.getByRole('button', { name: 'Labels' })).toBeVisible();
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
