// Keyboard path e2e (v0.3 plan Task 12, Review Focus 5): the whole
// path — create project → import CSV → open TABLES → run → expand
// receipt — is driven with the keyboard only (the OS file chooser
// excepted; Playwright intercepts it). After every step the focused
// element must show a visible focus indicator (computed outline or
// box-shadow).
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/axe';

const OSWEGO = readFileSync(
  new URL('../../fixtures/data/oswego.csv', import.meta.url),
);

async function assertFocusVisible(page: Page, context: string): Promise<void> {
  const ok = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null || el === document.body || el === document.documentElement) {
      return false;
    }
    const cs = getComputedStyle(el);
    const outline = cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px';
    return outline || cs.boxShadow !== 'none';
  });
  expect(ok, `focus indicator missing at ${context}`).toBe(true);
}

/** Tabs forward until `target` holds focus; every stop on the way must
 *  show a focus indicator. */
async function tabTo(page: Page, target: Locator, context: string): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (
      await target
        .evaluate((el) => el === document.activeElement)
        .catch(() => false)
    ) {
      await assertFocusVisible(page, context);
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error(`never reached ${context} by Tab`);
}

/** Tabs forward until focus is anywhere inside `container` (for grid
 *  widgets whose inner controls live behind arrow-key navigation). */
async function tabInto(
  page: Page,
  container: Locator,
  context: string,
): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (await container.evaluate((el) => el.contains(document.activeElement))) {
      await assertFocusVisible(page, context);
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error(`never reached ${context} by Tab`);
}

/** Presses `key` until `target` holds focus (grid/row internals). */
async function arrowTo(
  page: Page,
  target: Locator,
  key: string,
  context: string,
): Promise<void> {
  for (let i = 0; i < 30; i++) {
    if (
      await target
        .evaluate((el) => el === document.activeElement)
        .catch(() => false)
    ) {
      await assertFocusVisible(page, context);
      return;
    }
    await page.keyboard.press(key);
  }
  throw new Error(`never reached ${context} by ${key}`);
}

test('keyboard path test', async ({ page }) => {
  // Owner-approved 2026-11-12, this test only: ~20–24 s alone but hits
  // the 30 s default inside AxeBuilder.analyze under the full suite
  // (main run 43208388072; PR #56 run 43250830143).
  test.setTimeout(60_000);
  await page.goto('/');

  // Create a project.
  const create = page.getByRole('button', { name: 'New project' });
  await tabTo(page, create, 'New project button');
  await page.keyboard.press('Enter');
  const nameInput = page.getByRole('textbox', { name: 'Project name' });
  await expect(nameInput).toBeFocused();
  await assertFocusVisible(page, 'project name input');
  await page.keyboard.type('Keyboard project');
  const createSubmit = page.getByRole('button', { name: 'Create' });
  await tabTo(page, createSubmit, 'Create button');
  await page.keyboard.press('Enter');

  // Open the project: the row link lives inside the grid's arrow-key
  // navigation, not the tab order.
  const grid = page.getByRole('grid', { name: 'Projects' });
  await tabInto(page, grid, 'projects grid');
  const projectLink = page.getByRole('link', { name: 'Keyboard project' });
  await arrowTo(page, projectLink, 'ArrowRight', 'project link');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Keyboard project' }),
  ).toBeVisible();

  // Import the CSV (the chooser itself is outside the page).
  const importLink = page.getByRole('link', { name: 'Import data' });
  await tabTo(page, importLink, 'Import data link');
  await page.keyboard.press('Enter');
  const chooseFile = page.getByRole('button', { name: 'Choose file' });
  await tabTo(page, chooseFile, 'Choose file button');
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles({
    name: 'oswego.csv',
    mimeType: 'text/csv',
    buffer: OSWEGO,
  });

  // Walk the wizard: preview → settings → confirm → progress → done.
  await expect(
    page.getByRole('columnheader', { name: /VANILLA/ }),
  ).toBeVisible();
  await expectNoA11yViolations(page, 'wizard preview (keyboard path)');
  const next = page.getByRole('button', { name: 'Next' });
  await tabTo(page, next, 'wizard Next (preview)');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Record key' }),
  ).toBeVisible();
  await tabTo(page, next, 'wizard Next (settings)');
  await page.keyboard.press('Enter');
  const importButton = page.getByRole('button', {
    name: 'Import',
    exact: true,
  });
  await tabTo(page, importButton, 'wizard Import');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Dataset version 1 created.')).toBeVisible();

  // Project → analysis workspace.
  const back = page.getByRole('link', { name: 'Back to project' });
  await tabTo(page, back, 'Back to project link');
  await page.keyboard.press('Enter');
  const analysisLink = page.getByRole('link', {
    name: 'Analysis workspace',
  });
  await tabTo(page, analysisLink, 'Analysis workspace link');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Analysis' }),
  ).toBeVisible();

  // Open the TABLES dialog through the procedure menu.
  const procedure = page.getByRole('button', { name: 'Run procedure' });
  await tabTo(page, procedure, 'Run procedure button');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'TABLES' });
  await expect(dialog).toBeVisible();
  await expectNoA11yViolations(page, 'TABLES dialog (keyboard path)');

  // Exposure: VANILLA (integer levels auto-orient).
  const exposure = page.getByRole('button', { name: /Exposure variable/ });
  await tabTo(page, exposure, 'exposure select');
  await page.keyboard.press('Enter');
  await page.keyboard.press('v');
  await page.keyboard.press('Enter');

  // Outcome: ILL.
  const outcome = page.getByRole('button', { name: /Outcome variable/ });
  await tabTo(page, outcome, 'outcome select');
  await page.keyboard.press('Enter');
  await page.keyboard.press('i');
  await page.keyboard.press('Enter');

  // Run.
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await tabTo(page, run, 'Run button');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', {
      name: 'TABLES VANILLA × ILL — oswego.csv v1',
    }),
  ).toBeVisible();
  await expectNoA11yViolations(page, 'workspace with result card');

  // v1.2 Task 9: run one LOGISTIC through the same keyboard-only path.
  await tabTo(page, procedure, 'Run procedure button for LOGISTIC');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const logistic = page.getByRole('dialog', { name: 'LOGISTIC', exact: true });
  await expect(logistic).toBeVisible();
  const dependent = page.getByRole('button', { name: /Dependent variable/ });
  await tabTo(page, dependent, 'dependent variable select');
  await page.keyboard.press('Enter');
  await page.keyboard.press('i');
  await page.keyboard.press('Enter');
  const age = logistic.getByRole('checkbox', { name: 'AGE', exact: true });
  await tabTo(page, age, 'AGE predictor checkbox');
  await page.keyboard.press(' ');
  const logisticRun = logistic.getByRole('button', { name: 'Run', exact: true });
  await tabTo(page, logisticRun, 'LOGISTIC Run button');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'LOGISTIC ILL = AGE — oswego.csv v1' }),
  ).toBeVisible();
  await expectNoA11yViolations(page, 'LOGISTIC result (keyboard path)');

  // Expand the receipt.
  const receipt = page.getByRole('button', { name: 'Receipt' }).first();
  await tabTo(page, receipt, 'Receipt disclosure');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Copy receipt JSON' }),
  ).toBeVisible();
  await expectNoA11yViolations(page, 'expanded receipt (keyboard path)');
});

test('keyboard path: calculator', async ({ page }) => {
  // v1.0 Task 14: open a calculator, fill it, calculate and expand the
  // receipt — keyboard only.
  await page.goto('/calc/proportion');

  const numerator = page.getByLabel('Numerator');
  await tabTo(page, numerator, 'Numerator field');
  await page.keyboard.type('12');
  const denominator = page.getByLabel('Denominator');
  await tabTo(page, denominator, 'Denominator field');
  await page.keyboard.type('40');

  const calculate = page.getByRole('button', { name: 'Calculate' });
  await tabTo(page, calculate, 'Calculate button');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible();
  await expect(page).toHaveURL(/numerator=12/);
  await expectNoA11yViolations(page, 'calculator result (keyboard path)');

  // Expand the receipt.
  const receipt = page.getByRole('button', { name: 'Receipt' });
  await tabTo(page, receipt, 'Receipt disclosure');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Copy receipt JSON' }),
  ).toBeVisible();
  await expectNoA11yViolations(page, 'calc receipt (keyboard path)');
});

test('keyboard path: guide to a calculator result', async ({ page }) => {
  // v1.0 Task 23: through the which-calculator guide by keyboard to a
  // computed result — options are links, so Tab + Enter is the path.
  await page.goto('/calc/guide');

  const counts = page.getByRole('link', {
    name: 'I have counts or a table',
  });
  await tabTo(page, counts, 'guide first option');
  await page.keyboard.press('Enter');

  const proportion = page.getByRole('link', {
    name: 'One proportion — x out of n',
  });
  await tabTo(page, proportion, 'guide counts option');
  await page.keyboard.press('Enter');

  const estimate = page.getByRole('link', {
    name: 'Estimate the proportion and its confidence interval',
  });
  await tabTo(page, estimate, 'guide proportion option');
  await page.keyboard.press('Enter');

  const open = page.getByRole('link', { name: 'Open Proportion' });
  await tabTo(page, open, 'open suggested calculator');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Proportion' }),
  ).toBeVisible();

  const numerator = page.getByLabel('Numerator');
  await tabTo(page, numerator, 'Numerator field');
  await page.keyboard.type('12');
  const denominator = page.getByLabel('Denominator');
  await tabTo(page, denominator, 'Denominator field');
  await page.keyboard.type('40');

  const calculate = page.getByRole('button', { name: 'Calculate' });
  await tabTo(page, calculate, 'Calculate button');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible();
  await expectNoA11yViolations(page, 'guide to result (keyboard path)');
});

const KOBO_FORM = readFileSync(
  new URL('../../fixtures/bridge/kobo/epiora_bridge_kobo/kobo_v2.xlsx', import.meta.url),
);
const KOBO_EXPORT = readFileSync(
  new URL('../../fixtures/bridge/kobo/epiora_bridge_kobo/export.xlsx', import.meta.url),
);
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

test('keyboard path: Kobo bridge import', async ({ page }) => {
  // v1.2 Task 17b: create/open a project and import one Kobo export
  // with the keyboard only; the OS file chooser remains the same
  // Playwright exception as the CSV path.
  test.setTimeout(90_000);
  await page.goto('/');

  // Create and open the project with the keyboard as well; only the OS
  // file chooser is outside the keyboard-driven page path.
  const create = page.getByRole('button', { name: 'New project' });
  await tabTo(page, create, 'New project button');
  await page.keyboard.press('Enter');
  const nameInput = page.getByRole('textbox', { name: 'Project name' });
  await expect(nameInput).toBeFocused();
  await assertFocusVisible(page, 'bridge project name input');
  await page.keyboard.type('Keyboard bridge');
  const createSubmit = page.getByRole('button', { name: 'Create' });
  await tabTo(page, createSubmit, 'Create button');
  await page.keyboard.press('Enter');

  const projects = page.getByRole('grid', { name: 'Projects' });
  await tabInto(page, projects, 'projects grid');
  const projectLink = page.getByRole('link', { name: 'Keyboard bridge' });
  await arrowTo(page, projectLink, 'ArrowRight', 'bridge project link');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Keyboard bridge' }),
  ).toBeVisible();
  const importLink = page.getByRole('link', { name: 'Import data' });
  await tabTo(page, importLink, 'Import data link');
  await page.keyboard.press('Enter');

  const tablist = page.getByRole('tablist', { name: 'Import source' });
  await tabInto(page, tablist, 'import source tabs');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Connect a collection source' }),
  ).toBeVisible();

  const chooseForm = page.getByRole('button', { name: 'Choose form or dictionary' });
  await tabTo(page, chooseForm, 'Choose form or dictionary button');
  const formChooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await formChooser).setFiles({
    name: 'kobo_v2.xlsx',
    mimeType: XLSX_MIME,
    buffer: KOBO_FORM,
  });

  const chooseExport = page.getByRole('button', { name: 'Choose data export' });
  await tabTo(page, chooseExport, 'Choose data export button');
  const exportChooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await exportChooser).setFiles({
    name: 'export.xlsx',
    mimeType: XLSX_MIME,
    buffer: KOBO_EXPORT,
  });

  const readFiles = page.getByRole('button', { name: 'Read export files' });
  await tabTo(page, readFiles, 'Read export files button');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expectNoA11yViolations(page, 'bridge import report (keyboard path)');

  const importButton = page.getByRole('button', { name: 'Import', exact: true });
  await tabTo(page, importButton, 'bridge Import button');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Bridge import complete' }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('2 dataset versions written.')).toBeVisible();
  await expectNoA11yViolations(page, 'bridge import done (keyboard path)');
});
