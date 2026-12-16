// Collection-bridge Connect flow e2e (v1.2 Task 17b, spec §6.3/§7):
// the browser leg reads the owner-reviewed Kobo XLSForm + export files;
// the desktop leg drives the API form through the same renderer IPC
// contract with Tauri mocked at window.__TAURI_INTERNALS__.invoke, so
// no credential or network leaves the test machine.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const KOBO_FORM = readFileSync(
  new URL('../../fixtures/bridge/kobo/epiora_bridge_kobo/kobo_v2.xlsx', import.meta.url),
);
const KOBO_EXPORT = readFileSync(
  new URL('../../fixtures/bridge/kobo/epiora_bridge_kobo/export.xlsx', import.meta.url),
);
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function createProject(page: Page): Promise<string> {
  return page.evaluate(async () => (await window.dataApi.createProject('Bridge test')).id);
}

async function gotoImport(page: Page): Promise<string> {
  await page.goto('/');
  const projectId = await createProject(page);
  await page.goto(`/p/${projectId}/import`);
  return projectId;
}

async function openBridgeTab(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Kobo, ODK or REDCap' }).click();
  await expect(
    page.getByRole('heading', { name: 'Connect a collection source' }),
  ).toBeVisible();
  await expect(page.locator('input[type=file]')).toHaveCount(2);
}

async function openImport(page: Page): Promise<string> {
  const projectId = await gotoImport(page);
  await openBridgeTab(page);
  return projectId;
}

async function chooseFile(
  page: Page,
  buttonLabel: string,
  name: string,
  buffer: Buffer,
): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: buttonLabel }).click();
  await (await chooser).setFiles({ name, mimeType: XLSX_MIME, buffer });
}

async function expectKoboReportAndImport(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Import report' })).toBeVisible();
  await expect(page.getByRole('grid', { name: 'Datasets to import' })).toContainText(
    'epiora_bridge_kobo',
  );
  await expect(page.getByRole('grid', { name: 'Datasets to import' })).toContainText('members');
  await expect(
    page.getByText('repeat group emitted as a linked child dataset'),
  ).toBeVisible();
  await expect(page.getByRole('grid', { name: 'Choice labels' })).toContainText('symptoms');
  await expect(page.getByRole('grid', { name: 'Choice labels' })).toContainText('Rash');

  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Bridge import complete' }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('2 dataset versions written.')).toBeVisible();
}

async function expectKoboProjectRows(page: Page, projectId: string): Promise<void> {
  await page.goto(`/p/${projectId}`);
  await expect(page.getByRole('row', { name: /epiora_bridge_kobo/ })).toContainText('v1');
  await expect(page.getByRole('row', { name: /members/ })).toContainText('v1');
}

test('kobo_file_import_shows_report (browser files)', async ({ page }) => {
  test.setTimeout(90_000);
  const projectId = await openImport(page);

  await chooseFile(page, 'Choose form or dictionary', 'kobo_v2.xlsx', KOBO_FORM);
  await chooseFile(page, 'Choose data export', 'export.xlsx', KOBO_EXPORT);
  await page.getByRole('button', { name: 'Read export files' }).click();

  await expectKoboReportAndImport(page);
  await expectKoboProjectRows(page, projectId);
});

test('kobo_file_import_shows_report (desktop API pull)', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill('Bridge test');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('link', { name: 'Bridge test' })).toBeVisible();
  const projectId = await page.evaluate(async () => {
    const projects = await window.dataApi.listProjects();
    return projects.find((project) => project.name === 'Bridge test')?.id ?? '';
  });
  expect(projectId).not.toBe('');

  // Install the IPC mock only after the app modules have loaded. The
  // data worker therefore keeps its browser store backend; the Connect
  // flow itself detects the desktop shell dynamically, exactly as it
  // does when Tauri injects these internals before first render.
  await page.evaluate(
    ({ formBytes, exportBytes }) => {
      const calls: { command: string; args: unknown }[] = [];
      const win = window as Window & {
        __bridgeIpcCalls?: typeof calls;
        __TAURI_INTERNALS__?: { invoke: (command: string, args: unknown) => Promise<unknown> };
      };
      win.__bridgeIpcCalls = calls;
      win.__TAURI_INTERNALS__ = {
        invoke: async (command: string, args: unknown) => {
          calls.push({ command, args });
          if (command === 'bridge_set_secret' || command === 'bridge_forget') return null;
          if (command === 'bridge_list_forms') {
            return [
              {
                id: 'asset-1',
                name: 'Epiora bridge test (Kobo)',
                project_id: 'project-1',
                version: 'v2',
              },
            ];
          }
          if (command === 'bridge_pull') {
            return {
              form_name: 'kobo_v2.xlsx',
              form_bytes: formBytes,
              export_name: 'export.xlsx',
              export_bytes: exportBytes,
              row_count: 2,
            };
          }
          throw new Error(`unexpected IPC command ${command}`);
        },
      };
    },
    { formBytes: Array.from(KOBO_FORM), exportBytes: Array.from(KOBO_EXPORT) },
  );
  // Navigate inside the already loaded SPA: the browser store backend
  // stays selected, while the Connect flow first mounts with the
  // desktop-shell marker present.
  await page.getByRole('link', { name: 'Bridge test' }).click();
  await page.getByRole('link', { name: 'Import data' }).click();
  await openBridgeTab(page);

  // React Aria visually hides the native input and renders the clickable
  // radio affordance inside its label; click the visible label text like a
  // user rather than the hidden input's centre.
  await page.getByText('Server connection', { exact: true }).click();
  await page.getByLabel('Server URL').fill('https://kobo.example.org');
  await page.getByLabel('Account').fill('analyst');
  await page.getByLabel('API token').fill('e2e-secret-token');
  await page.getByRole('button', { name: 'List forms' }).click();
  await expect(page.getByRole('radio', { name: /Epiora bridge test/ })).toBeVisible();
  await expect(page.getByLabel('API token')).toHaveValue('');

  await page.getByRole('button', { name: 'Pull form' }).click();
  await expectKoboReportAndImport(page);

  const calls = await page.evaluate(() => {
    const win = window as Window & {
      __bridgeIpcCalls?: { command: string; args: unknown }[];
    };
    return win.__bridgeIpcCalls ?? [];
  });
  const secretCalls = calls.filter((call) => JSON.stringify(call.args).includes('e2e-secret-token'));
  expect(secretCalls.map((call) => call.command)).toEqual(['bridge_set_secret']);
  await expectKoboProjectRows(page, projectId);
});
