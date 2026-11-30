// DEFINE dialog regression e2e (v1.1 Task 16 fix round): both grammar
// forms are produced canonically and applied to the real working view.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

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
  await expect(page.getByRole('button', { name: 'Run procedure' })).toBeEnabled();
}

async function openDefine(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Run procedure' }).click();
  await page.getByRole('menuitem', { name: 'DEFINE', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'DEFINE', exact: true })).toBeVisible();
}

test('define_dialog_prints_and_applies_typed_and_expression_forms', async ({ page }) => {
  const seed = await seedOswego(page);
  await openWorkspace(page, seed);
  const editor = page.getByRole('textbox', { name: 'Program', exact: true });
  const dialog = page.getByRole('dialog', { name: 'DEFINE', exact: true });

  await openDefine(page);
  await expect(page.getByRole('radio', { name: 'Typed column' })).toBeChecked();
  await page.getByLabel('Name', { exact: true }).fill('TYPEDCOL');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(editor).toHaveValue('DEFINE TYPEDCOL NUMERIC');

  await openDefine(page);
  await page.getByText('Expression column', { exact: true }).click();
  await expect(page.getByRole('radio', { name: 'NUMERIC' })).toHaveCount(0);
  await page.getByLabel('Name', { exact: true }).fill('EXPRCOL');
  await page.getByRole('textbox', { name: 'Expression', exact: true }).fill('AGE + 1');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(editor).toHaveValue('DEFINE TYPEDCOL NUMERIC\nDEFINE EXPRCOL = (AGE + 1)');

  await page.getByRole('button', { name: 'Save as new version' }).click();
  await expect(page.getByText('Saved as version 2.')).toBeVisible();
  await page.goto(`/p/${seed.projectId}/d/${seed.datasetId}`);
  await expect(page.getByRole('columnheader', { name: /TYPEDCOL/ })).toHaveText(
    /^TYPEDCOL\s*real · 75 missing$/,
  );
  await expect(page.getByRole('columnheader', { name: /EXPRCOL/ })).toHaveText(
    /^EXPRCOL\s*integer · 0 missing$/,
  );
});
