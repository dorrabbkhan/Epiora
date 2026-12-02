// Owner Phase-2 release-fix additions (v1.1 Task 23 fix round):
// working-view columns feed procedure dialogs, and the program
// editor's highlighted-overlay selection stays translucent and readable.
import { readFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { ECOLI_FILES, seedLegacyProject } from './helpers/legacy';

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

async function openWorkspace(page: Page, projectId: string): Promise<void> {
  await page.goto(`/p/${projectId}/analysis`);
  await expect(page.getByRole('heading', { name: 'Analysis' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Program', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run procedure' })).toBeEnabled();
}

async function openCommandDialog(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Run procedure' }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
  await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible();
}

async function pick(page: Page, label: RegExp | string, option: string): Promise<void> {
  await page.getByRole('button', { name: label }).focus();
  await page.keyboard.press('Enter');
  const item = page.getByRole('option', { name: option, exact: true });
  await expect(item).toBeVisible();
  await item.click();
}

test('working_view_columns_feed_freq_and_disappear_after_undo', async ({ page }) => {
  test.setTimeout(180_000);
  const projectId = await seedLegacyProject(page, ECOLI_FILES);
  await openWorkspace(page, projectId);
  const datasetButton = page.getByRole('button', { name: /Dataset/ });
  if (!(await datasetButton.textContent())?.includes('FoodHistory')) {
    await pick(page, 'Dataset', 'FoodHistory');
  }
  const working = page.getByRole('region', { name: 'Working view' });
  await expect(working).toContainText(/0 recipe steps · 359 rows/, { timeout: 60_000 });

  await openCommandDialog(page, 'DEFINE');
  await page.getByLabel('Name', { exact: true }).fill('AgeGroup');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(working).toContainText(/1 recipe step · 359 rows/, { timeout: 60_000 });

  await openCommandDialog(page, 'RECODE');
  await page.getByLabel('Source variable', { exact: true }).fill('Age');
  await page.getByLabel('Target variable', { exact: true }).fill('AgeGroup');
  await page.getByLabel('Rules', { exact: true }).fill('LOVALUE - 17 = 1\n18 - 49 = 2\n50 - HIVALUE = 3');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(working).toContainText(/2 recipe steps · 359 rows/, { timeout: 60_000 });

  await openCommandDialog(page, 'FREQ');
  const freqDialog = page.getByRole('dialog', { name: 'FREQ', exact: true });
  await expect(freqDialog.getByText('AgeGroup', { exact: true })).toBeVisible();
  await freqDialog.getByText('AgeGroup', { exact: true }).click();
  await page.getByRole('button', { name: 'Run', exact: true }).click();

  await expect(
    page.getByRole('heading', { name: 'FREQ AgeGroup — FoodHistory v1' }),
  ).toBeVisible({ timeout: 60_000 });
  const table = page.getByRole('table', { name: 'FREQ — AgeGroup' });
  await expect(table).toBeVisible();
  const rows = table.locator('tbody tr');
  await expect(rows).toHaveCount(3);
  const expected = [
    ['1.0', '38'],
    ['2.0', '238'],
    ['3.0', '80'],
  ] as const;
  for (const [index, [label, count]] of expected.entries()) {
    await expect(rows.nth(index).locator('th').first()).toHaveText(label);
    await expect(rows.nth(index).locator('td').first()).toHaveText(count);
  }
  await expect(page.getByText('N = 359, missing = 3', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Undo last step' }).click();
  await expect(working).toContainText(/1 recipe step · 359 rows/, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Undo last step' }).click();
  await expect(working).toContainText(/0 recipe steps · 359 rows/, { timeout: 60_000 });

  await openCommandDialog(page, 'FREQ');
  await expect(freqDialog.getByText('AgeGroup', { exact: true })).toHaveCount(0);
});

test('procedure_dialogs_prune_selections_removed_from_working_view', async ({ page }) => {
  test.setTimeout(180_000);
  const projectId = await seedLegacyProject(page, ECOLI_FILES);
  await openWorkspace(page, projectId);
  const datasetButton = page.getByRole('button', { name: /Dataset/ });
  if (!(await datasetButton.textContent())?.includes('FoodHistory')) {
    await pick(page, 'Dataset', 'FoodHistory');
  }
  const working = page.getByRole('region', { name: 'Working view' });
  await expect(working).toContainText(/0 recipe steps · 359 rows/, { timeout: 60_000 });

  await openCommandDialog(page, 'DEFINE');
  await page.getByLabel('Name', { exact: true }).fill('AgeGroup');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(working).toContainText(/1 recipe step · 359 rows/, { timeout: 60_000 });

  await openCommandDialog(page, 'RECODE');
  await page.getByLabel('Source variable', { exact: true }).fill('Age');
  await page.getByLabel('Target variable', { exact: true }).fill('AgeGroup');
  await page.getByLabel('Rules', { exact: true }).fill('LOVALUE - 17 = 1\n18 - 49 = 2\n50 - HIVALUE = 3');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(working).toContainText(/2 recipe steps · 359 rows/, { timeout: 60_000 });

  await openCommandDialog(page, 'FREQ');
  const freqDialog = page.getByRole('dialog', { name: 'FREQ', exact: true });
  const ageGroupFreq = freqDialog.getByRole('checkbox', { name: 'AgeGroup', exact: true });
  await freqDialog.getByText('AgeGroup', { exact: true }).click();
  await expect(ageGroupFreq).toBeChecked();
  await freqDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(freqDialog).not.toBeVisible();

  await openCommandDialog(page, 'TABLES');
  const tablesDialog = page.getByRole('dialog', { name: 'TABLES', exact: true });
  await pick(page, /Exposure variable/, 'AgeGroup');
  await tablesDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(tablesDialog).not.toBeVisible();

  await page.getByRole('button', { name: 'Undo last step' }).click();
  await expect(working).toContainText(/1 recipe step · 359 rows/, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Undo last step' }).click();
  await expect(working).toContainText(/0 recipe steps · 359 rows/, { timeout: 60_000 });

  await openCommandDialog(page, 'FREQ');
  await expect(freqDialog.getByRole('checkbox', { name: 'AgeGroup', exact: true })).toHaveCount(0);
  await expect(freqDialog.getByRole('checkbox', { checked: true })).toHaveCount(0);
  const age = freqDialog.getByRole('checkbox', { name: 'Age', exact: true });
  await freqDialog.getByText('Age', { exact: true }).click();
  await expect(age).toBeChecked();
  await freqDialog.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'FREQ Age — FoodHistory v1' }),
  ).toBeVisible({ timeout: 60_000 });

  await openCommandDialog(page, 'TABLES');
  const exposure = tablesDialog.getByRole('button', { name: /Exposure variable/ });
  await exposure.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option', { name: 'AgeGroup', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(exposure).not.toContainText('AgeGroup');
  await pick(page, /Outcome variable/, 'Age');
  await expect(tablesDialog.getByRole('button', { name: 'Run', exact: true })).toBeDisabled();
});

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(serialized: string): Rgba {
  const numbers = serialized.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)?.map(Number) ?? [];
  if (numbers.length < 3) throw new Error(`unparseable colour: ${serialized}`);
  const scale = serialized.startsWith('color(') ? 1 : 1 / 255;
  const alpha = serialized.includes('/') || serialized.startsWith('rgba(')
    ? (numbers[3] ?? 1)
    : 1;
  return {
    r: numbers[0]! * scale,
    g: numbers[1]! * scale,
    b: numbers[2]! * scale,
    a: alpha > 1 ? alpha / 100 : alpha,
  };
}

function composite(fg: Rgba, bg: Rgba): Rgba {
  return {
    r: fg.a * fg.r + (1 - fg.a) * bg.r,
    g: fg.a * fg.g + (1 - fg.a) * bg.g,
    b: fg.a * fg.b + (1 - fg.a) * bg.b,
    a: 1,
  };
}

function luminance({ r, g, b }: Rgba): number {
  const channel = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(fg: Rgba, bg: Rgba): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('program_editor_selection_is_translucent_and_high_contrast_readable', async ({
  page,
}, testInfo: TestInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const seed = await seedOswego(page);
  await openWorkspace(page, seed.projectId);
  const editor = page.getByRole('textbox', { name: 'Program', exact: true });
  await editor.fill('abc def\nghi jkl');
  await editor.focus();
  await page.keyboard.press('Control+A');

  const readColors = () =>
    editor.evaluate((el) => {
      const codeArea = el.parentElement;
      const overlayToken = codeArea?.querySelector('[aria-hidden="true"] span');
      const surface = codeArea?.parentElement;
      if (overlayToken === null || overlayToken === undefined || surface === null || surface === undefined) {
        throw new Error('program editor overlay or surface not found');
      }
      return {
        selection: getComputedStyle(el, '::selection').backgroundColor,
        text: getComputedStyle(overlayToken).color,
        surface: getComputedStyle(surface).backgroundColor,
      };
    });
  const dark = await readColors();
  await testInfo.attach('program-editor-selection-dark', {
    body: await page.screenshot({ fullPage: false }),
    contentType: 'image/png',
  });
  expect(parseColor(dark.selection).a).toBeGreaterThan(0);
  expect(parseColor(dark.selection).a).toBeLessThan(1);

  await page.emulateMedia({ colorScheme: 'dark', contrast: 'more' });
  const hc = await readColors();
  const selection = parseColor(hc.selection);
  const surface = parseColor(hc.surface);
  const text = parseColor(hc.text);
  const effectiveBackground = composite(selection, surface);
  expect(contrastRatio(text, effectiveBackground)).toBeGreaterThanOrEqual(7);
});
