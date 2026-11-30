// Program output-command e2e (v1.1 Task 16 fix round): DISPLAY/notes,
// LIST and explicit WRITE-form support are driven through the real
// editor, worker, engine and store.
import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/axe';

interface Seed {
  projectId: string;
  datasetId: string;
}

async function seedPairs(page: Page): Promise<Seed> {
  await page.goto('/');
  return page.evaluate(async () => {
    const api = window.dataApi;
    const project = await api.createProject('Program output');
    const bytes = new TextEncoder().encode('ID,X\n1,10\n2,20\n');
    const { sessionId, inspection } = await api.inspectFile(
      'outdata.csv',
      bytes.buffer as ArrayBuffer,
    );
    const result = await api.commitImport(
      sessionId,
      { projectId: project.id, datasetName: 'outdata' },
      inspection.settings,
      false,
      () => {},
    );
    return { projectId: project.id, datasetId: result.datasetId };
  });
}

test('display_list_and_write_forms_are_shown_or_reported', async ({ page }) => {
  const seed = await seedPairs(page);
  await page.goto(`/p/${seed.projectId}/analysis`);
  await expect(page.getByRole('textbox', { name: 'Program', exact: true })).toBeVisible();

  await page.getByRole('textbox', { name: 'Program', exact: true }).fill(
    'DISPLAY RECIPE\nLIST ID X\nWRITE REPLACE "EPI7" outdata *\nWRITE APPEND "EPI7" outdata *\n',
  );
  await page.getByRole('button', { name: 'Run all' }).click();

  const output = page.getByRole('region', { name: 'Program output' });
  await expect(output).toContainText('DISPLAY RECIPE');
  await expect(output).toContainText(/DISPLAY RECIPE[\s\S]*LIST ID X/);
  await expect(output).toContainText('Showing first 2 of 2 rows');
  const listTable = output.getByRole('table', { name: 'LIST ID X' });
  await expect(listTable).toContainText('ID');
  await expect(listTable).toContainText('X');
  expect(await listTable.getByRole('row').nth(1).locator('td').allTextContents()).toEqual(['1', '10']);
  expect(await listTable.getByRole('row').nth(2).locator('td').allTextContents()).toEqual(['2', '20']);

  const warnings = page.getByRole('region', { name: 'Program warnings' });
  await expect(warnings).toContainText('WRITE APPEND');
  await expect(page.getByText('Unsupported commands: WRITE APPEND')).toBeVisible();

  const versions = await page.evaluate(
    (datasetId) => window.dataApi.listVersions(datasetId),
    seed.datasetId,
  );
  expect(versions.map((version) => version.version)).toEqual([1, 2]);
  const written = await page.evaluate(
    (datasetId) => window.dataApi.getVersionPage(datasetId, 2, 0, 10),
    seed.datasetId,
  );
  expect(written.total).toBe(2);
  expect(written.rows).toEqual([
    ['1', '10'],
    ['2', '20'],
  ]);
  await expectNoA11yViolations(page, 'program output notes and list');
});
