// v1.1 Task 23 release-fix regression tests: a 77-column legacy grid
// scrolls horizontally inside itself, and a wide output-log result
// table scrolls inside its own table container — never the page.
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { chooseFiles, ECOLI_FILES, seedLegacyProject } from './helpers/legacy';

const UTF8_COMMA = readFileSync(
  new URL('../../fixtures/import/utf8_comma/input.csv', import.meta.url),
  'utf8',
);

async function attachViewportScreenshot(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  await testInfo.attach(name, {
    body: await page.screenshot({ fullPage: false }),
    contentType: 'image/png',
  });
}

async function expectInsideHorizontalBox(inner: Locator, outer: Locator): Promise<void> {
  await expect
    .poll(async () => {
      const innerBox = await inner.boundingBox();
      const outerBox = await outer.boundingBox();
      if (innerBox === null || outerBox === null) return false;
      return (
        innerBox.x >= outerBox.x - 1 &&
        innerBox.x + innerBox.width <= outerBox.x + outerBox.width + 1
      );
    })
    .toBe(true);
}

test('wide_legacy_grid_scrolls_inside_itself_and_arrowright_reveals_the_last_column', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/legacy');
  await chooseFiles(page, ECOLI_FILES);
  await expect(page.getByRole('heading', { name: /Preview EColi/ })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('heading', { name: 'EColi' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('link', { name: 'FoodHistory', exact: true }).click();

  const grid = page.getByRole('grid', { name: /FoodHistory/ });
  await expect(grid).toBeVisible();
  await expect(page.getByRole('button', { name: 'Codes' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Labels' })).toHaveCount(0);
  const firstHeader = grid.getByRole('columnheader').first();
  await expect(firstHeader).toContainText('UniqueKey');
  const firstHeaderSize = await firstHeader.evaluate((el) => ({
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }));
  expect(firstHeaderSize.scrollWidth).toBeLessThanOrEqual(firstHeaderSize.clientWidth);
  await expect(firstHeader.locator('span').first()).toHaveAttribute('title', 'UniqueKey');

  const globalRecordId = '0051f8fb-e983-4223-a853-26f6c8f34a75';
  const globalRecordCell = grid.locator('[role="gridcell"][data-r="0"][data-c="2"]');
  await expect(globalRecordCell).toHaveText(globalRecordId);
  await expect(globalRecordCell).toHaveAttribute('title', globalRecordId);
  const missingCell = grid.locator('[role="gridcell"][data-r="0"][data-c="5"]');
  await expect(missingCell).toHaveText('');
  expect(await missingCell.evaluate((el) => el.hasAttribute('title'))).toBe(false);

  const gridSize = await grid.evaluate((el) => ({
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }));
  expect(gridSize.scrollWidth).toBeGreaterThan(gridSize.clientWidth);

  await grid.evaluate((el) => {
    el.scrollTop = 10 * 48;
  });
  await expect
    .poll(async () => {
      const headerBox = await firstHeader.boundingBox();
      const gridBox = await grid.boundingBox();
      return headerBox === null || gridBox === null
        ? Number.POSITIVE_INFINITY
        : Math.abs(headerBox.y - gridBox.y);
    })
    .toBeLessThanOrEqual(1);

  const alignmentColumn = 5;
  const alignedHeader = grid.getByRole('columnheader').nth(alignmentColumn);
  const alignedBodyCell = grid.locator(
    `[role="gridcell"][data-r="10"][data-c="${alignmentColumn}"]`,
  );
  await expect(alignedBodyCell).toBeAttached();
  await grid.evaluate((el) => {
    el.scrollLeft = 240;
  });
  await expect
    .poll(async () => {
      const headerBox = await alignedHeader.boundingBox();
      const bodyBox = await alignedBodyCell.boundingBox();
      return headerBox === null || bodyBox === null
        ? Number.POSITIVE_INFINITY
        : Math.abs(headerBox.x - bodyBox.x);
    })
    .toBeLessThanOrEqual(1);

  const lastHeader = grid.getByRole('columnheader').last();
  await expect(lastHeader).toContainText('LabResults');
  await grid.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expectInsideHorizontalBox(lastHeader, grid);
  await attachViewportScreenshot(page, testInfo, 'ecoli-foodhistory-grid-1280x800');

  await grid.evaluate((el) => {
    el.scrollLeft = 0;
    el.scrollTop = 0;
  });
  const columnCount = Number(await grid.getAttribute('aria-colcount'));
  await grid.locator('[role="gridcell"][data-r="0"][data-c="0"]').click();
  for (let i = 1; i < columnCount; i++) {
    await page.keyboard.press('ArrowRight');
  }
  const active = await page.evaluate(() => {
    const el = document.activeElement;
    return el instanceof HTMLElement ? { r: el.dataset.r, c: el.dataset.c } : null;
  });
  expect(active).toEqual({ r: '0', c: String(columnCount - 1) });
  await expectInsideHorizontalBox(
    grid.locator(`[role="gridcell"][data-r="0"][data-c="${columnCount - 1}"]`),
    grid,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    1280,
  );
});

async function openEcoliTablesDialog(page: Page): Promise<void> {
  const projectId = await seedLegacyProject(page, ECOLI_FILES);
  await page.goto(`/p/${projectId}/analysis`);
  await expect(page.getByRole('heading', { name: 'Analysis' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Working view' })).toContainText(
    /0 recipe steps · 359 rows/,
    { timeout: 60_000 },
  );
  const datasetButton = page.getByRole('button', { name: /Dataset/ });
  if (!(await datasetButton.textContent())?.includes('FoodHistory')) {
    await datasetButton.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('option', { name: 'FoodHistory', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Run procedure' }).click();
  await page.getByRole('menuitem', { name: 'TABLES', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'TABLES', exact: true })).toBeVisible();
}

async function verticallyOverlaps(inner: Locator, outer: Locator): Promise<boolean> {
  const innerBox = await inner.boundingBox();
  const outerBox = await outer.boundingBox();
  if (innerBox === null || outerBox === null) return false;
  return (
    innerBox.y < outerBox.y + outerBox.height &&
    innerBox.y + innerBox.height > outerBox.y
  );
}

async function expectInsideVerticalBox(inner: Locator, outer: Locator): Promise<void> {
  await expect
    .poll(async () => {
      const innerBox = await inner.boundingBox();
      const outerBox = await outer.boundingBox();
      if (innerBox === null || outerBox === null) return false;
      return (
        innerBox.y >= outerBox.y - 1 &&
        innerBox.y + innerBox.height <= outerBox.y + outerBox.height + 1
      );
    })
    .toBe(true);
}

test('tables_exposure_dropdown_scrolls_inside_popover', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openEcoliTablesDialog(page);

  const exposure = page.getByRole('button', { name: /Exposure variable/ });
  await exposure.focus();
  await page.keyboard.press('Enter');
  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible();
  const popover = page.locator('[data-trigger="Select"]').filter({ has: listbox });
  await expect(popover).toBeVisible();

  const metrics = await popover.evaluate((el) => ({
    clientHeight: el.clientHeight,
    overflowY: getComputedStyle(el).overflowY,
    scrollHeight: el.scrollHeight,
  }));
  expect(metrics.overflowY).toMatch(/^(auto|scroll)$/);
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  const listboxScrollHeight = await listbox.evaluate((el) => el.scrollHeight);
  expect(listboxScrollHeight).toBeGreaterThan(metrics.clientHeight);

  const lastOption = listbox.getByRole('option', { name: 'LabResults', exact: true });
  await expect(lastOption).toBeAttached();
  expect(await verticallyOverlaps(lastOption, popover)).toBe(false);

  const paintLeak = await popover.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const stop = Math.min(window.innerHeight, rect.bottom + 240);
    let scanned = 0;
    for (let y = rect.bottom + 2; y < stop; y += 8) {
      scanned += 1;
      const hit = document
        .elementsFromPoint(x, y)
        .find((hitEl) => hitEl.getAttribute('role') === 'option');
      if (hit !== undefined) return { scanned, text: hit.textContent };
    }
    return { scanned, text: null };
  });
  expect(paintLeak.scanned).toBeGreaterThan(0);
  expect(paintLeak.text).toBeNull();

  await page.keyboard.press('End');
  await expectInsideVerticalBox(lastOption, popover);
  await lastOption.click();
  await expect(exposure).toContainText('LabResults');
});

async function seedAgeNameTables(page: Page): Promise<string> {
  return page.evaluate(async (csv) => {
    const api = window.dataApi;
    const project = await api.createProject('Wide result table');
    const bytes = new TextEncoder().encode(csv);
    const { sessionId, inspection } = await api.inspectFile(
      'input.csv',
      bytes.buffer as ArrayBuffer,
    );
    const result = await api.commitImport(
      sessionId,
      { projectId: project.id, datasetName: 'input.csv' },
      inspection.settings,
      false,
      () => {},
    );
    await api.runTables(project.id, result.datasetId, 1, {
      exposure: { name: 'AGE', levels: null },
      outcome: {
        name: 'NAME',
        levels: [
          { type: 'text', value: 'alice' },
          { type: 'text', value: 'bob' },
        ],
      },
      stratify_by: [],
      include_missing: false,
    });
    return project.id;
  }, UTF8_COMMA);
}

test('wide_result_table_scrolls_inside_its_own_container_not_the_page', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const projectId = await seedAgeNameTables(page);
  await page.goto(`/p/${projectId}/analysis`);

  const card = page.getByRole('article', { name: 'TABLES AGE × NAME — input.csv v1' });
  await expect(card).toBeVisible();
  const chiTable = card.getByRole('table', { name: 'χ² test' });
  await expect(chiTable).toBeVisible();
  const explainHeader = chiTable.getByRole('columnheader', { name: 'Explain' });
  await expect(explainHeader).toBeAttached();

  const marked = await explainHeader.evaluate((el) => {
    let node = el.parentElement;
    while (node !== null) {
      const style = getComputedStyle(node);
      if (
        (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
        node.scrollWidth > node.clientWidth
      ) {
        node.setAttribute('data-wide-result-scroller', '');
        return { found: true, tag: node.tagName.toLowerCase() };
      }
      node = node.parentElement;
    }
    return { found: false, tag: '' };
  });
  expect(marked).toEqual({ found: true, tag: 'div' });
  const scroller = page.locator('[data-wide-result-scroller]');
  await scroller.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expectInsideHorizontalBox(explainHeader, scroller);
  await attachViewportScreenshot(page, testInfo, 'tables-age-name-result-1280x800');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    1280,
  );
});
