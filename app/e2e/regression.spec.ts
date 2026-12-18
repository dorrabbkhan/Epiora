// REGRESS/LOGISTIC dialog and result e2e (v1.2 plan Task 9): the
// dialog writes canonical command text into the program editor, the
// planner runs it through the model wasm, and the stored card shows
// coefficient cells, notes, explain, receipt and Export R. The CSVs
// reproduce the deterministic v1.2 model fixture data in-browser;
// String(number) round-trips the same IEEE doubles the fixture uses.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { formatNumber } from '../src/ui/format';

interface Seed {
  projectId: string;
  datasetId: string;
}

function logisticMainCsv(): string {
  const rows = ['y01,x1,x2'];
  for (let i = 1; i <= 80; i++) {
    const x1 = (i - 41) / 20;
    const x2 = (((i * 7) % 13) - 6) / 4 + (i % 5) / 20;
    const group = (i - 1) % 3;
    const effect = group === 1 ? 0.5 : group === 2 ? -0.3 : 0;
    const noise = ((((i * 17) % 11) - 5) / 5) * 2.2;
    const y = -0.1 + 0.9 * x1 + 0.4 * x2 + effect + noise > 0 ? 1 : 0;
    rows.push(`${y},${x1},${x2}`);
  }
  return `${rows.join('\n')}\n`;
}

function separationCsv(): string {
  const xs = [
    ...Array.from({ length: 4 }, () => -3),
    ...Array.from({ length: 4 }, () => -2),
    ...Array.from({ length: 4 }, () => -1),
    ...Array.from({ length: 4 }, () => 0),
    ...Array.from({ length: 2 }, () => 1),
    ...Array.from({ length: 2 }, () => 2),
    ...Array.from({ length: 2 }, () => 3),
  ];
  return `x,y_complete\n${xs.map((x) => `${x},${x > 0 ? 1 : 0}`).join('\n')}\n`;
}

async function seedCsv(page: Page, csv: string): Promise<Seed> {
  await page.goto('/');
  return page.evaluate(async (csv) => {
    const api = window.dataApi;
    const project = await api.createProject('Regression');
    const bytes = new TextEncoder().encode(csv);
    const { sessionId, inspection } = await api.inspectFile(
      'model.csv',
      bytes.buffer as ArrayBuffer,
    );
    const result = await api.commitImport(
      sessionId,
      { projectId: project.id, datasetName: 'model.csv' },
      inspection.settings,
      false,
      () => {},
    );
    return { projectId: project.id, datasetId: result.datasetId };
  }, csv);
}

async function openWorkspace(page: Page, seed: Seed): Promise<void> {
  await page.goto(`/p/${seed.projectId}/analysis`);
  await expect(page.getByRole('heading', { name: 'Analysis' })).toBeVisible();
}

async function openLogisticDialog(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Run procedure' }).click();
  await page.getByRole('menuitem', { name: 'LOGISTIC', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'LOGISTIC', exact: true }),
  ).toBeVisible();
}

async function pick(page: Page, label: RegExp | string, option: string): Promise<void> {
  await page.getByRole('button', { name: label }).focus();
  await page.keyboard.press('Enter');
  const item = page.getByRole('option', { name: option, exact: true });
  await expect(item).toBeVisible();
  await item.click();
}

function exactText(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
}

async function check(page: Page, dialog: string, name: string): Promise<void> {
  const root = page.getByRole('dialog', { name: dialog });
  const box = root.getByRole('checkbox', { name, exact: true });
  await root.locator('label').filter({ hasText: exactText(name) }).click();
  await expect(box).toBeChecked();
}

test('logistic_from_dialog_writes_command_and_shows_or', async ({ page }) => {
  const seed = await seedCsv(page, logisticMainCsv());
  await openWorkspace(page, seed);
  await openLogisticDialog(page);

  await pick(page, /Dependent variable/, 'y01');
  await check(page, 'LOGISTIC', 'x1');
  await check(page, 'LOGISTIC', 'x2');
  await page.getByRole('button', { name: 'Run', exact: true }).click();

  const title = 'LOGISTIC y01 = x1 x2 — model.csv v1';
  const card = page.getByRole('article', { name: title });
  await expect(card).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Program', exact: true })).toHaveValue(
    /LOGISTIC y01 = x1 x2 PVALUE=0\.95/,
  );

  const expectedOr = formatNumber(2.5318745433429717);
  const x1Row = card.getByRole('row').filter({
    has: page.getByRole('rowheader', { name: 'x1', exact: true }),
  });
  await expect(
    x1Row.getByRole('cell', { name: expectedOr, exact: true }),
  ).toBeVisible();
  await expect(card.getByRole('button', { name: 'Receipt' })).toBeVisible();

  await x1Row.getByRole('button', { name: 'Explain' }).click();
  const explain = page.getByRole('dialog', { name: /Explain — x1/ });
  await expect(explain).toBeVisible();
  await expect(
    explain.getByText(/coefficient is the fitted change in the log odds/i),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(explain).toBeHidden();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: 'Export to R' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^epiora-logistic-[0-9a-f]{12}\.zip$/);
  const zip = unzipSync(new Uint8Array(readFileSync(await download.path())));
  expect(Object.keys(zip).sort()).toEqual(['analysis.R', 'data.csv', 'receipt.json']);
  expect(strFromU8(zip['analysis.R']!)).toContain('glm(');
  const receipt = JSON.parse(strFromU8(zip['receipt.json']!)) as { procedure: string };
  expect(receipt.procedure).toBe('logistic');
});

test('separation_shows_reason_not_number', async ({ page }) => {
  const seed = await seedCsv(page, separationCsv());
  await openWorkspace(page, seed);
  await openLogisticDialog(page);

  await pick(page, /Dependent variable/, 'y_complete');
  await check(page, 'LOGISTIC', 'x');
  await page.getByRole('button', { name: 'Run', exact: true }).click();

  const card = page.getByRole('article', {
    name: 'LOGISTIC y_complete = x — model.csv v1',
  });
  await expect(card).toBeVisible();
  await expect(
    card.getByText(/binary outcome is separated by the model terms/i),
  ).toBeVisible();
  const xRow = card.getByRole('row').filter({
    has: page.getByRole('rowheader', { name: 'x', exact: true }),
  });
  await expect(xRow).toContainText('the logistic fit is separated');
  expect(await xRow.innerText()).not.toMatch(/\d/);
});
