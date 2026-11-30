// Migration report, own-output comparison and command register e2e
// (v1.1 plan Task 17, spec §6.2/§7.3).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { importSample } from './helpers/legacy';

const OSWEGO_HTML = join(process.cwd(), '..', 'fixtures', 'ei7', 'oswego.html');
const REGISTER_JSON = join(process.cwd(), '..', 'crates', 'epiora-lang', 'register.json');

const OSWEGO_PROGRAM = `READ Oswego
FREQ SEX
TABLES VANILLA ILL
TABLES VANILLA ILL STRATAVAR=SEX
MEANS AGE
MEANS AGE SEX
QUIT
`;

async function openReport(page: Page): Promise<string> {
  const projectId = await importSample(page);
  await page.getByRole('link', { name: 'Migration report' }).click();
  await expect(page).toHaveURL(/\/p\/[^/]+\/report$/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Migration report' })).toBeVisible();
  return projectId;
}

test('report_lists_every_report_entry', async ({ page }) => {
  test.setTimeout(120_000);
  const projectId = await openReport(page);
  const expected = await page.evaluate(async (pid) => {
    const report = await window.dataApi.getMigrationReport(pid);
    return (JSON.parse(report?.json ?? '[]') as unknown[]).length;
  }, projectId);
  const entries = page.getByRole('grid', { name: 'Import report entries' });
  await expect(entries.locator('tbody tr')).toHaveCount(expected);
  await expect(entries.getByRole('row', { name: /field_not_imported/ }).first()).toBeVisible();
  await expect(entries.getByRole('row', { name: /column_not_imported/ }).first()).toBeVisible();
  const fields = page.getByRole('grid', { name: 'Oswego fields' });
  await expect(fields.getByRole('row', { name: /ILL/ }).first()).toContainText('YesNo');
  await expect(fields.getByRole('row', { name: /ILL/ }).first()).toContainText('boolean');
});

test('report_import_facts_stay_pinned_after_working_view_write', async ({ page }) => {
  test.setTimeout(120_000);
  const projectId = await openReport(page);
  const heading = page.getByRole('heading', { name: /Oswego — 75 records/ });
  await expect(heading).toBeVisible();
  const fields = page.getByRole('grid', { name: 'Oswego fields' });
  const importedRows = await fields.locator('tbody tr').allTextContents();

  const written = await page.evaluate(async (pid) => {
    const api = window.dataApi;
    const oswego = (await api.listDatasets(pid)).find((d) => d.name === 'Oswego')!;
    const session = await api.openSession(pid, oswego.id, oswego.currentVersion);
    await api.applyCommand(session.sessionId, 'DEFINE PINNED_EXTRA = 1');
    await api.applyCommand(session.sessionId, 'SELECT ILL = 1');
    const version = await api.writeSession(session.sessionId);
    const pageData = await api.getVersionPage(oswego.id, version.version, 0, 0);
    return {
      version: version.version,
      total: pageData.total,
      columns: pageData.columns.map((column) => column.name),
    };
  }, projectId);
  expect(written.version).toBe(2);
  expect(written.total).not.toBe(75);
  expect(written.columns).toContain('PINNED_EXTRA');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Migration report' })).toBeVisible();
  await expect(heading).toBeVisible();
  const pinnedFields = page.getByRole('grid', { name: 'Oswego fields' });
  await expect(pinnedFields).not.toContainText('PINNED_EXTRA');
  expect(await pinnedFields.locator('tbody tr').allTextContents()).toEqual(importedRows);
});

test('report_links_validation_entries', async ({ page }) => {
  test.setTimeout(120_000);
  const projectId = await openReport(page);
  await page.evaluate(
    ({ pid, text }) => window.dataApi.saveProgram(pid, 'Oswego validation program', text),
    { pid: projectId, text: OSWEGO_PROGRAM },
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Migration report' })).toBeVisible();

  const validation = page.getByRole('region', { name: 'Validation' });
  await expect(validation.getByRole('link', { name: 'freq.total' })).toHaveAttribute(
    'href',
    '/validation#freq.total',
  );
  await expect(
    validation.getByRole('link', { name: 'two_by_two.odds_ratio.estimate' }),
  ).toHaveAttribute('href', '/validation#two_by_two.odds_ratio.estimate');
  await expect(validation.getByRole('link', { name: 'means.overall.mean' })).toHaveAttribute(
    'href',
    '/validation#means.overall.mean',
  );
  await expect(validation.getByText('fixtures/R/', { exact: false }).first()).toBeVisible();
});

test('own_output_equal_and_different_values_shown', async ({ page }) => {
  test.setTimeout(180_000);
  const projectId = await openReport(page);
  await page.evaluate(
    ({ pid, text }) => window.dataApi.saveProgram(pid, 'Oswego reference', text),
    { pid: projectId, text: OSWEGO_PROGRAM },
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Migration report' })).toBeVisible();

  const html = readFileSync(OSWEGO_HTML);
  const edited = Buffer.from(html.toString('utf8').replace('23.4545', '23.4546'), 'utf8');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose Epi Info output files' }).click();
  await (await chooser).setFiles([
    { name: 'oswego.html', mimeType: 'text/html', buffer: html },
    { name: 'oswego-edited.html', mimeType: 'text/html', buffer: edited },
  ]);

  const original = page.getByRole('region', { name: 'oswego.html' });
  await expect(original.getByText('Equal').first()).toBeVisible({ timeout: 120_000 });
  await expect(original.getByText('Different')).toHaveCount(0);
  const changed = page.getByRole('region', { name: 'oswego-edited.html' });
  await expect(changed.getByText('Different').first()).toBeVisible();
  const changedRow = changed.getByRole('row', { name: /Odds Ratio \(cross product\) Estimate/ }).first();
  await expect(changedRow).toContainText('23.4546');
  await expect(changedRow).toContainText('Different');
});

test('download_is_self_contained_html', async ({ page }) => {
  test.setTimeout(120_000);
  await openReport(page);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download report as HTML' }).click();
  const download = await downloadPromise;
  const path = await download.path();
  const html = readFileSync(path, 'utf8');
  expect(html).toContain('<!doctype html>');
  expect(html).toContain('Migration report');
  expect(html).toContain('field_not_imported');
  expect(html).toContain('<style>');
  expect(html).not.toMatch(/<script\b/i);
  expect(html).not.toMatch(/<link\b/i);
  expect(html).not.toMatch(/\ssrc\s*=/i);
});

test('register_route_lists_every_command', async ({ page }) => {
  await page.goto('/validation');
  await page.getByRole('link', { name: 'Command register' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('heading', { name: 'Command register' })).toBeVisible();
  const register = JSON.parse(readFileSync(REGISTER_JSON, 'utf8')) as {
    commands: { name: string }[];
  };
  const commands = page.getByRole('grid', { name: 'Commands' });
  await expect(commands.locator('tbody tr')).toHaveCount(register.commands.length, { timeout: 60_000 });
  const freq = commands.getByRole('row', { name: /^FREQ/ });
  await expect(freq).toContainText('Method choice (Task 14)');
  await expect(freq).toContainText('missing');
  const log = page.getByRole('grid', { name: 'Functions' }).getByRole('row', { name: /^LOG/ });
  await expect(log).toContainText('Method choices (Task 14)');
  await expect(log).toContainText('LOG support and base choice');
});
