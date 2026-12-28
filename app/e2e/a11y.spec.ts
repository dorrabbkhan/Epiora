// axe on every route, light and dark (spec §9.3, Task 7 Step 2).
// v1.0 Task 24: `/validation` is in ROUTES, so the loop below covers
// the dossier in every project (three engines) and both schemes.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/axe';
import { ROUTES } from './routes';
import { walkToPreview } from './helpers/legacy';

for (const colorScheme of ['light', 'dark'] as const) {
  for (const route of ROUTES) {
    test(`${route} in ${colorScheme} has no axe violations`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(route);
      await expectNoA11yViolations(page, `${route} (${colorScheme})`);
    });
  }
}


// Legacy preview and re-import are states rather than directly seeded
// URLs: cover them in the same light/dark matrix with one seeded project.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`legacy preview and reimport in ${colorScheme} have no axe violations`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme });
    await walkToPreview(page);
    await expectNoA11yViolations(page, `legacy preview (${colorScheme})`);
    await page.getByRole('button', { name: 'Confirm import' }).click();
    await expect(page).toHaveURL(/\/p\/[^/]+$/, { timeout: 60_000 });
    const projectId = page.url().split('/p/')[1]!;
    await page.goto(`/p/${projectId}/reimport`);
    await expect(page.getByRole('heading', { name: 'Re-import a newer copy' })).toBeVisible();
    await expectNoA11yViolations(page, `legacy reimport (${colorScheme})`);
    await page.goto(`/p/${projectId}/report`);
    await expect(page.getByRole('grid', { name: 'Import report entries' })).toBeVisible();
    await expectNoA11yViolations(page, `legacy migration report (${colorScheme})`);
  });
}

// v1.0 Task 14: one calculator per family — counts, person_time,
// continuous, sample_size, power, other — plus a rendered result.
const CALC_ROUTES = [
  '/calc/matched_case_control',
  '/calc/rate_compare',
  '/calc/mean_ci',
  '/calc/ss_proportion',
  '/calc/power_cohort',
  '/calc/random_numbers',
  '/calc/two_by_two?strata=10,11;4,20&conf_level=95',
  // v1.0 Task 23: a result carrying an assumption note (sparse 2×2 →
  // expected_count_below_5 under the Crude table).
  '/calc/two_by_two?strata=1,2;3,8&conf_level=95',
] as const;

for (const colorScheme of ['light', 'dark'] as const) {
  for (const route of CALC_ROUTES) {
    test(`${route} in ${colorScheme} has no axe violations`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(route);
      await expectNoA11yViolations(page, `${route} (${colorScheme})`);
    });
  }
}

// v1.0 Task 16: the open explain panel — words, expanded "Show the
// maths" disclosure and the steps table — gets the axe pass in every
// engine (the spec's projects) and both schemes, and the formula is a
// `<math>` element with an accessible label.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`open explain panel in ${colorScheme} has no axe violations`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/calc/two_by_two?strata=10,11;4,20&conf_level=95');
    await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible();
    const row = page.getByRole('row').filter({
      has: page.getByRole('rowheader', {
        name: 'Odds ratio — estimate',
        exact: true,
      }),
    }).first();
    await row.getByRole('button', { name: 'Explain' }).click();
    const dialog = page.getByRole('dialog', { name: /Explain/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Show the maths' }).click();
    const math = dialog.locator('math');
    await expect(math).toHaveCount(1);
    await expect(math).toHaveAttribute('aria-label', /.+/);
    await expectNoA11yViolations(
      page,
      `open explain panel (${colorScheme})`,
    );
  });
}

// v1.2 Task 17b: the collection-bridge Connect flow is a tab state of
// the import route, not a URL of its own. Cover its initial source step
// in every engine, both colour schemes, at 320px and at 200% zoom.
async function openConnectFlow(page: Page): Promise<void> {
  await page.goto('/');
  const projectId = await page.evaluate(async () =>
    (await window.dataApi.createProject('Bridge axe')).id,
  );
  await page.goto(`/p/${projectId}/import`);
  await page.getByRole('tab', { name: 'Kobo, ODK or REDCap' }).click();
  await expect(
    page.getByRole('heading', { name: 'Connect a collection source' }),
  ).toBeVisible();
}

const KOBO_FORM = readFileSync(
  new URL('../../fixtures/bridge/kobo/epiora_bridge_kobo/kobo_v2.xlsx', import.meta.url),
);
const KOBO_EXPORT = readFileSync(
  new URL('../../fixtures/bridge/kobo/epiora_bridge_kobo/export.xlsx', import.meta.url),
);
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function chooseBridgeFile(
  page: Page,
  buttonLabel: string,
  name: string,
  buffer: Buffer,
): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: buttonLabel }).click();
  await (await chooser).setFiles({ name, mimeType: XLSX_MIME, buffer });
}

async function openPopulatedKoboReport(page: Page): Promise<void> {
  await openConnectFlow(page);
  await chooseBridgeFile(page, 'Choose form or dictionary', 'kobo_v2.xlsx', KOBO_FORM);
  await chooseBridgeFile(page, 'Choose data export', 'export.xlsx', KOBO_EXPORT);
  await page.getByRole('button', { name: 'Read export files' }).click();
  await expect(page.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expect(page.getByRole('grid', { name: 'Datasets to import' })).toContainText(
    'epiora_bridge_kobo',
  );
}

async function expectNoDocumentHorizontalScroll(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.innerWidth);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`connect flow in ${colorScheme} has no axe violations`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openConnectFlow(page);
    await expectNoA11yViolations(page, `connect flow (${colorScheme})`);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`connect flow at 320px in ${colorScheme} has no axe violations`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme });
    await openConnectFlow(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await expectNoA11yViolations(page, `connect flow 320px (${colorScheme})`);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`connect flow at 200% zoom in ${colorScheme} has no axe violations`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme });
    await openConnectFlow(page);
    await page.evaluate(() => {
      document.documentElement.style.zoom = '2';
    });
    const widths = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(widths.scrollWidth).toBeLessThanOrEqual(widths.innerWidth);
    await expectNoA11yViolations(page, `connect flow 200% zoom (${colorScheme})`);
  });
}

test.describe('populated bridge report', () => {
  test.use({ serviceWorkers: 'block' });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`populated bridge report at 320px in ${colorScheme} has no axe violations`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: 320, height: 640 });
      await page.emulateMedia({ colorScheme });
      await openPopulatedKoboReport(page);
      await expectNoDocumentHorizontalScroll(page);
      await expectNoA11yViolations(page, `populated bridge report 320px (${colorScheme})`);
    });
  }

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`populated bridge report at 200% zoom in ${colorScheme} has no axe violations`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.emulateMedia({ colorScheme });
      await openPopulatedKoboReport(page);
      await page.evaluate(() => {
        document.documentElement.style.zoom = '2';
      });
      await expectNoDocumentHorizontalScroll(page);
      await expectNoA11yViolations(page, `populated bridge report 200% zoom (${colorScheme})`);
    });
  }
});

// v1.2 Task 20: the Use-with-AI page — static copy with the local
// server command, client snippets, the hosted endpoint URL and the
// privacy text — in every engine and both colour schemes.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`use-with-ai in ${colorScheme} has no axe violations`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/use-with-ai');
    await expect(
      page.getByRole('heading', { name: 'Use Epiora with AI' }),
    ).toBeVisible();
    await expect(page.getByText('npx -y @epiora/mcp')).toBeVisible();
    await expect(page.getByText('https://epiora-dev.netlify.app/mcp').first()).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'The hosted endpoint counts only' }),
    ).toBeVisible();
    await expectNoA11yViolations(page, `use-with-ai (${colorScheme})`);
  });
}

// v1.2 Task 9: the LOGISTIC dialog and its rendered result are states
// rather than routes; cover both in the same engine × colour-scheme
// matrix. The CSV reproduces the converging deterministic model fixture.
function logisticAxeCsv(): string {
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

async function seedLogisticProject(page: Page): Promise<string> {
  await page.goto('/');
  return page.evaluate(async (csv) => {
    const api = window.dataApi;
    const project = await api.createProject('Regression axe');
    const bytes = new TextEncoder().encode(csv);
    const { sessionId, inspection } = await api.inspectFile(
      'model.csv',
      bytes.buffer as ArrayBuffer,
    );
    await api.commitImport(
      sessionId,
      { projectId: project.id, datasetName: 'model.csv' },
      inspection.settings,
      false,
      () => {},
    );
    return project.id;
  }, logisticAxeCsv());
}

async function pickRegressionOption(page: Page, label: RegExp, option: string): Promise<void> {
  await page.getByRole('button', { name: label }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('option', { name: option, exact: true }).click();
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`regression dialog and result in ${colorScheme} have no axe violations`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme });
    const projectId = await seedLogisticProject(page);
    await page.goto(`/p/${projectId}/analysis`);
    await page.getByRole('button', { name: 'Run procedure' }).click();
    await page.getByRole('menuitem', { name: 'LOGISTIC', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'LOGISTIC', exact: true });
    await expect(dialog).toBeVisible();
    await expectNoA11yViolations(page, `LOGISTIC dialog (${colorScheme})`);

    await pickRegressionOption(page, /Dependent variable/, 'y01');
    const x1 = dialog.getByRole('checkbox', { name: 'x1', exact: true });
    await dialog.locator('label').filter({ hasText: /^x1$/ }).click();
    await expect(x1).toBeChecked();
    await dialog.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'LOGISTIC y01 = x1 — model.csv v1' }),
    ).toBeVisible();
    await expectNoA11yViolations(page, `LOGISTIC result (${colorScheme})`);
  });
}
