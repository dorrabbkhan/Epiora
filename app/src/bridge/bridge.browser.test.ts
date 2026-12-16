// Collection-bridge re-pull integration tests (v1.2 Task 17a, spec
// §6.3): the browser worker maps XLSForm+export bytes through
// epiora-bridge-wasm and refreshes the committed group through the
// composite RecordKeySpec diff. The export bytes stand in for a
// desktop API pull; the Tauri HTTP half has its own replay tests.

import { afterEach, describe, expect, it } from 'vitest';
import { csv, fixture, spawn, terminateSpawned } from '../worker/integration-helpers';
import type { BridgeFileInput } from '../worker/api';

import koboFormUrl from '../../../fixtures/bridge/kobo/epiora_bridge_kobo/kobo_v2.xlsx?url';
import koboExportUrl from '../../../fixtures/bridge/kobo/epiora_bridge_kobo/export.xlsx?url';

afterEach(terminateSpawned);

function koboCsv(age: number | string = 42, extraRow = false): ArrayBuffer {
  const rows = [
    '_uuid,household_id,visit_date,age_head,water_treated,distance_km,symptoms',
    `u1,H1,2024-01-02,${age},yes,3.5,fever`,
  ];
  if (extraRow) rows.push('u2,H2,2024-01-03,51,no,4.5,cough');
  return csv(`${rows.join('\n')}\n`);
}

async function input(age: number | string = 42, extraRow = false): Promise<BridgeFileInput> {
  return {
    platform: 'kobo',
    formName: 'kobo_v2.xlsx',
    formBytes: new Uint8Array(await fixture(koboFormUrl)),
    exportName: 'repull.csv',
    exportBytes: new Uint8Array(koboCsv(age, extraRow)),
  };
}


function redcapCsvInput(label: string): BridgeFileInput {
  const dictionary = [
    '"Variable / Field Name","Form Name","Section Header","Field Type","Field Label","Choices, Calculations, OR Slider Labels","Field Note","Text Validation Type OR Show Slider Number","Text Validation Min","Text Validation Max",Identifier?,"Branching Logic (Show field only if...)","Required Field?","Custom Alignment","Question Number (surveys only)","Matrix Group Name","Matrix Ranking?","Field Annotation"',
    `record_id,form_1,,text,"Record ID",,,,,,,,,,,,,`,
    `age,form_1,,text,"${label}",,,number,,,,,,,,,,`,
    '',
  ].join('\n');
  const data = 'record_id,age\n1,42\n';
  return {
    platform: 'redcap',
    formName: 'dictionary.csv',
    formBytes: new Uint8Array(csv(dictionary)),
    exportName: 'data.csv',
    exportBytes: new Uint8Array(csv(data)),
  };
}


function redcapSchemaInput(): BridgeFileInput {
  const dictionary = [
    '"Variable / Field Name","Form Name","Section Header","Field Type","Field Label","Choices, Calculations, OR Slider Labels","Field Note","Text Validation Type OR Show Slider Number","Text Validation Min","Text Validation Max",Identifier?,"Branching Logic (Show field only if...)","Required Field?","Custom Alignment","Question Number (surveys only)","Matrix Group Name","Matrix Ranking?","Field Annotation"',
    'record_id,form_1,,text,"Record ID",,,,,,,,,,,,,',
    'age,form_1,,text,"Age",,,number,,,,,,,,,,',
    'height,form_1,,text,"Height",,,number,,,,,,,,,,',
    '',
  ].join('\n');
  const data = 'record_id,age,height\n1,42,160\n';
  return {
    platform: 'redcap',
    formName: 'dictionary.csv',
    formBytes: new Uint8Array(csv(dictionary)),
    exportName: 'data.csv',
    exportBytes: new Uint8Array(csv(data)),
  };
}


function redcapRepeatExport(rows: string[]): BridgeFileInput {
  const dictionary = [
    '"Variable / Field Name","Form Name","Section Header","Field Type","Field Label","Choices, Calculations, OR Slider Labels","Field Note","Text Validation Type OR Show Slider Number","Text Validation Min","Text Validation Max",Identifier?,"Branching Logic (Show field only if...)","Required Field?","Custom Alignment","Question Number (surveys only)","Matrix Group Name","Matrix Ranking?","Field Annotation"',
    'record_id,demographics,,text,"Record ID",,,,,,,,,,,,,',
    'age,demographics,,text,"Age",,,number,,,,,,,,,,',
    '',
  ].join('\n');
  const data = `${['record_id,redcap_repeat_instrument,redcap_repeat_instance,age', ...rows].join('\n')}\n`;
  return {
    platform: 'redcap',
    formName: 'dictionary.csv',
    formBytes: new Uint8Array(csv(dictionary)),
    exportName: 'data.csv',
    exportBytes: new Uint8Array(csv(data)),
  };
}

function redcapRepeatingInput(includeRepeat: boolean): BridgeFileInput {
  const rows = ['1,,,42'];
  if (includeRepeat) rows.push('1,vitals,1,');
  return redcapRepeatExport(rows);
}

function redcapRepeatInstancesInput(instances: string[]): BridgeFileInput {
  const rows = instances.map((instance) => `1,vitals,${instance},`);
  return redcapRepeatExport(['1,,,42', ...rows]);
}

async function xlsxInput(): Promise<BridgeFileInput> {
  return {
    platform: 'kobo',
    formName: 'kobo_v2.xlsx',
    formBytes: new Uint8Array(await fixture(koboFormUrl)),
    exportName: 'export.xlsx',
    exportBytes: new Uint8Array(await fixture(koboExportUrl)),
  };
}

describe('collection bridge re-pull', () => {
  it('unchanged_repull_creates_no_version', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('bridge');
    const firstPreview = await api.inspectBridge(await xlsxInput());
    const first = await api.commitBridge(
      firstPreview.previewId,
      { projectId: project.id },
      true,
      () => {},
    );
    expect(first.unchanged).toBe(false);
    expect(first.versions).toHaveLength(2);
    expect(firstPreview.report.value_labels).toMatchObject({
      epiora_bridge_kobo: {
        symptoms: { rash: 'Rash' },
      },
    });
    expect(await api.listDatasetLinks(project.id)).toEqual([
      expect.objectContaining({
        parentDataset: 'epiora_bridge_kobo',
        childDataset: 'members',
        parentKey: '_index',
        childKey: '_parent_index',
      }),
    ]);

    const secondPreview = await api.inspectBridge(await xlsxInput());
    const diff = await api.diffBridge(secondPreview.previewId, first.rootDatasetId);
    expect(diff.unchanged).toBe(true);
    const second = await api.commitBridge(
      secondPreview.previewId,
      { datasetId: first.rootDatasetId },
      true,
      () => {},
    );
    expect(second.unchanged).toBe(true);
    expect(second.versions).toHaveLength(0);
    expect(await api.listVersions(first.rootDatasetId)).toHaveLength(1);
  }, 60_000);

  it('changed_repull_shows_diff', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('bridge');
    const firstPreview = await api.inspectBridge(await input());
    const first = await api.commitBridge(
      firstPreview.previewId,
      { projectId: project.id },
      true,
      () => {},
    );

    const changedPreview = await api.inspectBridge(await input(43, true));
    const diff = await api.diffBridge(changedPreview.previewId, first.rootDatasetId);
    expect(diff.unchanged).toBe(false);
    const root = diff.datasets.find((d) => d.name === 'epiora_bridge_kobo');
    expect(root).toMatchObject({ added: 1, removed: 0, changed: 1, unchanged: false });

    const second = await api.commitBridge(
      changedPreview.previewId,
      { datasetId: first.rootDatasetId },
      true,
      () => {},
    );
    expect(second.unchanged).toBe(false);
    expect(second.versions).toEqual([
      expect.objectContaining({ datasetId: first.rootDatasetId, version: 2 }),
    ]);
    expect(await api.listVersions(first.rootDatasetId)).toHaveLength(2);
  }, 60_000);

  it('repull_detects_change_above_max_safe_integer', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('bridge');
    const firstPreview = await api.inspectBridge(await input('9007199254740992'));
    const first = await api.commitBridge(
      firstPreview.previewId,
      { projectId: project.id },
      true,
      () => {},
    );

    const changedPreview = await api.inspectBridge(await input('9007199254740993'));
    const diff = await api.diffBridge(changedPreview.previewId, first.rootDatasetId);
    expect(diff.unchanged).toBe(false);
    const root = diff.datasets.find((d) => d.name === 'epiora_bridge_kobo');
    expect(root).toMatchObject({ added: 0, removed: 0, changed: 1, unchanged: false });
    expect(root?.samples.age_head).toHaveLength(1);

    const second = await api.commitBridge(
      changedPreview.previewId,
      { datasetId: first.rootDatasetId },
      true,
      () => {},
    );
    expect(second.versions).toEqual([
      expect.objectContaining({ datasetId: first.rootDatasetId, version: 2 }),
    ]);
    expect(await api.listVersions(first.rootDatasetId)).toHaveLength(2);
  }, 60_000);

  it('repull_keys_distinct_above_max_safe_integer', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('bridge');
    const source = redcapRepeatInstancesInput(['9007199254740992', '9007199254740993']);
    const firstPreview = await api.inspectBridge(source);
    expect(firstPreview.datasets.find((d) => d.name === 'vitals')?.rowCount).toBe(2);
    const first = await api.commitBridge(
      firstPreview.previewId,
      { projectId: project.id },
      true,
      () => {},
    );
    const child = first.versions.find((version) => version.name === 'vitals');
    expect(child).toBeDefined();
    expect((await api.getVersionPage(child!.datasetId, 1, 0, 10)).total).toBe(2);

    const secondPreview = await api.inspectBridge(source);
    const diff = await api.diffBridge(secondPreview.previewId, first.rootDatasetId);
    expect(diff.unchanged).toBe(true);
    const second = await api.commitBridge(
      secondPreview.previewId,
      { datasetId: first.rootDatasetId },
      true,
      () => {},
    );
    expect(second.unchanged).toBe(true);
    expect(second.versions).toEqual([]);
  }, 60_000);

  it('metadata_only_repull_creates_a_version', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('bridge');
    const firstPreview = await api.inspectBridge(redcapCsvInput('Age'));
    const first = await api.commitBridge(
      firstPreview.previewId,
      { projectId: project.id },
      true,
      () => {},
    );

    const relabelled = await api.inspectBridge(redcapCsvInput('Age at enrolment'));
    const diff = await api.diffBridge(relabelled.previewId, first.rootDatasetId);
    expect(diff.unchanged).toBe(false);
    expect(diff.datasets[0]).toMatchObject({ added: 0, removed: 0, changed: 0 });
    const second = await api.commitBridge(
      relabelled.previewId,
      { datasetId: first.rootDatasetId },
      true,
      () => {},
    );
    expect(second.unchanged).toBe(false);
    expect(second.versions).toEqual([
      expect.objectContaining({ datasetId: first.rootDatasetId, version: 2 }),
    ]);
    expect(await api.listVersions(first.rootDatasetId)).toHaveLength(2);
  }, 60_000);

  it('schema_repull_requires_explicit_acceptance', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('bridge');
    const firstPreview = await api.inspectBridge(redcapCsvInput('Age'));
    const first = await api.commitBridge(
      firstPreview.previewId,
      { projectId: project.id },
      true,
      () => {},
    );
    const changed = await api.inspectBridge(redcapSchemaInput());
    const diff = await api.diffBridge(changed.previewId, first.rootDatasetId);
    expect(diff.datasets[0]?.schema.added_columns).toEqual(['height']);

    let detail = '';
    try {
      await api.commitBridge(changed.previewId, { datasetId: first.rootDatasetId }, false, () => {});
    } catch (error) {
      detail = (error as { detail?: string }).detail ?? '';
    }
    expect(detail).toBe('schema_change_unaccepted');
    expect(await api.listVersions(first.rootDatasetId)).toHaveLength(1);

    const accepted = await api.commitBridge(
      changed.previewId,
      { datasetId: first.rootDatasetId },
      true,
      () => {},
    );
    expect(accepted.versions).toEqual([
      expect.objectContaining({ datasetId: first.rootDatasetId, version: 2 }),
    ]);
    expect(await api.listVersions(first.rootDatasetId)).toHaveLength(2);
  }, 60_000);

  it('platform_mismatch_is_not_a_bridge_repull', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('bridge');
    const firstPreview = await api.inspectBridge(redcapCsvInput('Age'));
    const first = await api.commitBridge(
      firstPreview.previewId,
      { projectId: project.id },
      true,
      () => {},
    );
    const kobo = await api.inspectBridge(await xlsxInput());
    let detail = '';
    try {
      await api.diffBridge(kobo.previewId, first.rootDatasetId);
    } catch (error) {
      detail = (error as { detail?: string }).detail ?? '';
    }
    expect(detail).toBe('reimport_source_mismatch');
  }, 60_000);

  it('missing_child_dataset_is_a_reported_repull_change', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('bridge');
    const firstPreview = await api.inspectBridge(redcapRepeatingInput(true));
    expect(firstPreview.datasets.map((dataset) => dataset.name)).toEqual(['redcap', 'vitals']);
    const first = await api.commitBridge(
      firstPreview.previewId,
      { projectId: project.id },
      true,
      () => {},
    );

    const withoutRepeat = await api.inspectBridge(redcapRepeatingInput(false));
    const diff = await api.diffBridge(withoutRepeat.previewId, first.rootDatasetId);
    expect(diff.unchanged).toBe(false);
    expect(diff.datasets).toEqual([
      expect.objectContaining({ name: 'redcap', status: 'unchanged' }),
      expect.objectContaining({ name: 'vitals', status: 'missing' }),
    ]);
    const repull = await api.commitBridge(
      withoutRepeat.previewId,
      { datasetId: first.rootDatasetId },
      true,
      () => {},
    );
    expect(repull.unchanged).toBe(false);
    expect(repull.versions).toEqual([]);
    expect(await api.listVersions(first.rootDatasetId)).toHaveLength(1);
  }, 60_000);

  it('successful_commit_consumes_preview_and_failure_keeps_it', async () => {
    const api = spawn(`t-${crypto.randomUUID()}`);
    const project = await api.createProject('bridge');
    const firstPreview = await api.inspectBridge(redcapCsvInput('Age'));
    const first = await api.commitBridge(
      firstPreview.previewId,
      { projectId: project.id },
      true,
      () => {},
    );

    let detail = '';
    try {
      await api.commitBridge(firstPreview.previewId, { projectId: project.id }, true, () => {});
    } catch (error) {
      detail = (error as { detail?: string }).detail ?? '';
    }
    expect(detail).toBe('session_not_found');
    detail = '';
    try {
      await api.discardBridgePreview(firstPreview.previewId);
    } catch (error) {
      detail = (error as { detail?: string }).detail ?? '';
    }
    expect(detail).toBe('session_not_found');

    const changed = await api.inspectBridge(redcapSchemaInput());
    detail = '';
    try {
      await api.commitBridge(changed.previewId, { datasetId: first.rootDatasetId }, false, () => {});
    } catch (error) {
      detail = (error as { detail?: string }).detail ?? '';
    }
    expect(detail).toBe('schema_change_unaccepted');
    const retry = await api.commitBridge(
      changed.previewId,
      { datasetId: first.rootDatasetId },
      true,
      () => {},
    );
    expect(retry.versions).toEqual([
      expect.objectContaining({ datasetId: first.rootDatasetId, version: 2 }),
    ]);
  }, 60_000);
});
