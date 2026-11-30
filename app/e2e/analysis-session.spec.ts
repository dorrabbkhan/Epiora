// Analysis-session failure regression (v1.1 Task 16 fix round): when
// the language session cannot open, the pre-existing procedure dialogs
// still run on the selected dataset version.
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
}

async function openDialog(page: Page, name: 'FREQ' | 'TABLES' | 'MEANS'): Promise<void> {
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

test('procedure_menu_still_runs_when_session_open_fails', async ({ page }) => {
  await page.goto('/');
  const seed = await seedOswego(page);
  // The workspace navigation reloads the document, so the failure patch
  // rides an init script and shadows the client proxy method as soon as
  // `main.tsx` assigns `window.dataApi` (the dataset.spec.ts pattern).
  await page.addInitScript(() => {
    let api: (typeof window)['dataApi'] | undefined;
    Object.defineProperty(window, 'dataApi', {
      configurable: true,
      get: () => api,
      set: (v) => {
        v.openOrResumeSession = () =>
          Promise.reject(new Error('simulated lang-wasm failure'));
        api = v;
      },
    });
  });
  await openWorkspace(page, seed);
  await expect(page.getByRole('alert')).toContainText(
    'The working-view session could not be opened.',
  );

  await openDialog(page, 'TABLES');
  await pick(page, /Exposure variable/, 'VANILLA');
  await pick(page, /Outcome variable/, 'ILL');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'TABLES VANILLA × ILL — oswego.csv v1' }),
  ).toBeVisible();
});
