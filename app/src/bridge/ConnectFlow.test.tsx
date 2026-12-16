// Connect flow component tests (v1.2 Task 17b, spec §6.3 and §7):
// file bytes go only to the worker bridge mapper; desktop secrets cross
// only bridge_set_secret, are cleared from the form immediately, and
// never appear in list/pull/forget arguments.
import type { ReactNode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BridgeCommitResult, BridgeInspection } from '../worker/api';
import { ConnectFlow } from './ConnectFlow';

const dataApi = vi.hoisted(() => ({
  inspectBridge: vi.fn(),
  diffBridge: vi.fn(),
  commitBridge: vi.fn(),
  discardBridgePreview: vi.fn(),
  cancelImport: vi.fn(),
}));

vi.mock('../worker/client', () => ({ dataApi }));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/project">{children}</a>,
}));


const ipc = vi.hoisted(() => ({
  bridgeSetSecret: vi.fn(),
  bridgeListForms: vi.fn(),
  bridgePull: vi.fn(),
  bridgeForget: vi.fn(),
  pulledExportInput: vi.fn((platform: string, pulled: {
    form_name: string;
    form_bytes: number[];
    export_name: string;
    export_bytes: number[];
  }) => ({
    platform,
    formName: pulled.form_name,
    formBytes: new Uint8Array(pulled.form_bytes),
    exportName: pulled.export_name,
    exportBytes: new Uint8Array(pulled.export_bytes),
  })),
}));

vi.mock('./bridge-client', () => ipc);

const inspection: BridgeInspection = {
  previewId: 'preview-1',
  platform: 'kobo',
  formName: 'kobo_v2.xlsx',
  exportName: 'export.xlsx',
  rootDataset: 'epiora_bridge_kobo',
  datasets: [{ name: 'epiora_bridge_kobo', rowCount: 1, contentHash: 'abc' }],
  links: [],
  key: { record: '_uuid', event: null, instance: null },
  report: { entries: [], columns: [] },
};

const committed: BridgeCommitResult = {
  projectId: 'project-1',
  rootDatasetId: 'root-1',
  unchanged: false,
  versions: [{ datasetId: 'root-1', name: 'epiora_bridge_kobo', version: 1, status: 'created' }],
};

function renderFlow({
  desktop = false,
  datasets = [],
}: {
  desktop?: boolean;
  datasets?: Parameters<typeof ConnectFlow>[0]['datasets'];
} = {}) {
  return render(
    <ConnectFlow
      projectId="project-1"
      datasets={datasets}
      desktop={desktop}
      onCommitted={vi.fn()}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  dataApi.inspectBridge.mockResolvedValue(inspection);
  dataApi.commitBridge.mockResolvedValue(committed);
  dataApi.diffBridge.mockResolvedValue({ unchanged: false, datasets: [] });
  dataApi.discardBridgePreview.mockResolvedValue(undefined);
  dataApi.cancelImport.mockResolvedValue(undefined);
  ipc.bridgeSetSecret.mockResolvedValue(undefined);
  ipc.bridgeListForms.mockResolvedValue([
    { id: 'form-1', name: 'Household survey', project_id: 'p1', version: 'v2' },
  ]);
  ipc.bridgePull.mockResolvedValue({
    form_name: 'kobo_v2.xlsx',
    form_bytes: [1, 2],
    export_name: 'export.xlsx',
    export_bytes: [3, 4],
    row_count: 1,
  });
  ipc.bridgeForget.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe('ConnectFlow file imports', () => {
  it('file_import_reads_form_and_export_then_commits_a_new_dataset', async () => {
    const user = userEvent.setup();
    const { container } = renderFlow();
    const inputs = container.querySelectorAll('input[type=file]');
    expect(inputs).toHaveLength(2);

    await user.upload(inputs[0] as HTMLInputElement, new File([new Uint8Array([1, 2])], 'kobo_v2.xlsx'));
    await user.upload(inputs[1] as HTMLInputElement, new File([new Uint8Array([3, 4])], 'export.xlsx'));
    await user.click(screen.getByRole('button', { name: 'Read export files' }));

    expect(await screen.findByRole('heading', { name: 'Import report' })).toBeInTheDocument();
    expect(dataApi.inspectBridge).toHaveBeenCalledTimes(1);
    const input = dataApi.inspectBridge.mock.calls[0]![0];
    expect(input).toMatchObject({
      platform: 'kobo',
      formName: 'kobo_v2.xlsx',
      exportName: 'export.xlsx',
    });
    expect(Array.from(input.formBytes)).toEqual([1, 2]);
    expect(Array.from(input.exportBytes)).toEqual([3, 4]);

    await user.click(screen.getByRole('button', { name: /^Import$/ }));
    expect(await screen.findByRole('heading', { name: 'Bridge import complete' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View dataset' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to project' })).toBeInTheDocument();
    expect(dataApi.commitBridge).toHaveBeenCalledWith(
      'preview-1',
      { projectId: 'project-1' },
      false,
      expect.any(Function),
    );
  });


  it('refresh_diff_requires_schema_acceptance_and_commits_to_the_target', async () => {
    const user = userEvent.setup();
    dataApi.diffBridge.mockResolvedValue({
      unchanged: false,
      datasets: [
        {
          name: 'epiora_bridge_kobo',
          datasetId: 'root-1',
          status: 'changed',
          added: 1,
          removed: 0,
          changed: 0,
          schema: { added_columns: ['height'], removed_columns: [], type_changes: [] },
          unchanged: false,
          samples: {},
        },
      ],
    });
    const bridgeDataset = {
      id: 'root-1',
      projectId: 'project-1',
      name: 'epiora_bridge_kobo',
      key: null,
      settings: {
        source: 'bridge',
        platform: 'kobo',
        dataset: 'epiora_bridge_kobo',
        rootDataset: 'epiora_bridge_kobo',
      },
      currentVersion: 2,
      createdAt: 'now',
    } as unknown as Parameters<typeof ConnectFlow>[0]['datasets'][number];
    const { container } = renderFlow({ datasets: [bridgeDataset] });

    await user.click(
      screen.getByRole('radio', { name: 'Update epiora_bridge_kobo (v2)' }),
    );
    const inputs = container.querySelectorAll('input[type=file]');
    await user.upload(inputs[0] as HTMLInputElement, new File([new Uint8Array([1])], 'kobo_v2.xlsx'));
    await user.upload(inputs[1] as HTMLInputElement, new File([new Uint8Array([2])], 'export.xlsx'));
    await user.click(screen.getByRole('button', { name: 'Read export files' }));

    expect(await screen.findByRole('heading', { name: 'Import report' })).toBeInTheDocument();
    expect(dataApi.diffBridge).toHaveBeenCalledWith('preview-1', 'root-1');
    expect(screen.getByRole('button', { name: /^Import$/ })).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: 'I accept the schema changes' }));
    await user.click(screen.getByRole('button', { name: /^Import$/ }));

    expect(await screen.findByRole('heading', { name: 'Bridge import complete' })).toBeInTheDocument();
    expect(dataApi.commitBridge).toHaveBeenCalledWith(
      'preview-1',
      { datasetId: 'root-1' },
      true,
      expect.any(Function),
    );
  });


  it('refresh_diff_failure_stays_on_source_and_discards_the_preview', async () => {
    const user = userEvent.setup();
    dataApi.diffBridge.mockRejectedValue({ detail: 'reimport_source_mismatch' });
    const bridgeDataset = {
      id: 'root-1',
      projectId: 'project-1',
      name: 'epiora_bridge_kobo',
      key: null,
      settings: {
        source: 'bridge',
        platform: 'kobo',
        dataset: 'epiora_bridge_kobo',
        rootDataset: 'epiora_bridge_kobo',
      },
      currentVersion: 2,
      createdAt: 'now',
    } as unknown as Parameters<typeof ConnectFlow>[0]['datasets'][number];
    const { container } = renderFlow({ datasets: [bridgeDataset] });

    await user.click(
      screen.getByRole('radio', { name: 'Update epiora_bridge_kobo (v2)' }),
    );
    const inputs = container.querySelectorAll('input[type=file]');
    await user.upload(inputs[0] as HTMLInputElement, new File([new Uint8Array([1])], 'kobo_v2.xlsx'));
    await user.upload(inputs[1] as HTMLInputElement, new File([new Uint8Array([2])], 'export.xlsx'));
    await user.click(screen.getByRole('button', { name: 'Read export files' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That export does not match the dataset chosen for refresh.',
    );
    expect(screen.queryByRole('heading', { name: 'Import report' })).not.toBeInTheDocument();
    expect(dataApi.discardBridgePreview).toHaveBeenCalledWith('preview-1');
  });


  it('metadata_only_refresh_does_not_claim_the_source_was_unchanged', async () => {
    const user = userEvent.setup();
    dataApi.commitBridge.mockResolvedValue({
      ...committed,
      unchanged: false,
      versions: [],
    });
    const { container } = renderFlow();
    const inputs = container.querySelectorAll('input[type=file]');
    await user.upload(inputs[0] as HTMLInputElement, new File([new Uint8Array([1])], 'kobo_v2.xlsx'));
    await user.upload(inputs[1] as HTMLInputElement, new File([new Uint8Array([2])], 'export.xlsx'));
    await user.click(screen.getByRole('button', { name: 'Read export files' }));
    await user.click(await screen.findByRole('button', { name: /^Import$/ }));

    expect(await screen.findByRole('heading', { name: 'Bridge import complete' })).toBeInTheDocument();
    expect(screen.getByText('No dataset versions were written; the bridge report was updated.')).toBeInTheDocument();
    expect(screen.queryByText(/source matched the current data/i)).not.toBeInTheDocument();
  });


  it('platform_change_clears_selected_files_and_their_inputs', async () => {
    const user = userEvent.setup();
    const { container } = renderFlow();
    const inputs = container.querySelectorAll('input[type=file]');
    await user.upload(inputs[0] as HTMLInputElement, new File([new Uint8Array([1])], 'kobo_v2.xlsx'));
    expect(screen.getByText('Form or dictionary: kobo_v2.xlsx')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'ODK Central' }));

    expect(screen.queryByText('Form or dictionary: kobo_v2.xlsx')).not.toBeInTheDocument();
    const resetInputs = container.querySelectorAll('input[type=file]');
    expect((resetInputs[0] as HTMLInputElement).files).toHaveLength(0);
  });

  it('file_import_requires_both_files', async () => {
    const user = userEvent.setup();
    renderFlow();

    await user.click(screen.getByRole('button', { name: 'Read export files' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Choose both the form or dictionary and the data export.',
    );
    expect(dataApi.inspectBridge).not.toHaveBeenCalled();
  });
});

describe('ConnectFlow desktop API', () => {
  async function fillApiForm(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('radio', { name: 'Server connection' }));
    await user.type(screen.getByLabelText('Server URL'), 'https://kobo.example');
    await user.type(screen.getByLabelText('Account'), 'analyst');
    await user.type(screen.getByLabelText('API token'), 'secret-token');
  }

  it('api_connect_sends_secret_once_and_never_to_list_or_pull', async () => {
    const user = userEvent.setup();
    renderFlow({ desktop: true });
    await fillApiForm(user);

    await user.click(screen.getByRole('button', { name: 'List forms' }));

    expect(await screen.findByRole('radio', { name: /Household survey/ })).toBeInTheDocument();
    expect(screen.getByLabelText('API token')).toHaveValue('');
    expect(ipc.bridgeSetSecret).toHaveBeenCalledTimes(1);
    expect(ipc.bridgeSetSecret.mock.calls[0]![0]).toEqual({
      platform: 'kobo',
      base_url: 'https://kobo.example',
      account: 'analyst',
      remember: true,
    });
    expect(ipc.bridgeSetSecret.mock.calls[0]![1]).toBe('secret-token');
    expect(ipc.bridgeListForms).toHaveBeenCalledTimes(1);
    expect(ipc.bridgeSetSecret.mock.invocationCallOrder[0]).toBeLessThan(
      ipc.bridgeListForms.mock.invocationCallOrder[0]!,
    );
    expect(JSON.stringify(ipc.bridgeListForms.mock.calls)).not.toContain('secret-token');

    await user.click(screen.getByRole('button', { name: 'Pull form' }));
    expect(await screen.findByRole('heading', { name: 'Import report' })).toBeInTheDocument();
    expect(JSON.stringify(ipc.bridgePull.mock.calls)).not.toContain('secret-token');
    expect(dataApi.inspectBridge).toHaveBeenCalledWith(
      expect.objectContaining({ formName: 'kobo_v2.xlsx', exportName: 'export.xlsx' }),
    );
  });


  it('api_connect_without_a_new_secret_uses_the_saved_token_store', async () => {
    const user = userEvent.setup();
    renderFlow({ desktop: true });

    await user.click(screen.getByRole('radio', { name: 'Server connection' }));
    await user.type(screen.getByLabelText('Server URL'), 'https://kobo.example');
    await user.type(screen.getByLabelText('Account'), 'analyst');
    await user.click(screen.getByRole('button', { name: 'List forms' }));

    expect(await screen.findByRole('radio', { name: /Household survey/ })).toBeInTheDocument();
    expect(ipc.bridgeSetSecret).not.toHaveBeenCalled();
    expect(ipc.bridgeListForms).toHaveBeenCalledWith({
      platform: 'kobo',
      base_url: 'https://kobo.example',
      account: 'analyst',
      remember: true,
    });
  });

  it('forget_is_available_before_listing_and_uses_only_source_identity', async () => {
    const user = userEvent.setup();
    renderFlow({ desktop: true });

    await user.click(screen.getByRole('radio', { name: 'Server connection' }));
    await user.type(screen.getByLabelText('Server URL'), 'https://kobo.example');
    await user.type(screen.getByLabelText('Account'), 'analyst');
    await user.click(screen.getByRole('button', { name: 'Forget saved credentials' }));

    await waitFor(() => expect(ipc.bridgeForget).toHaveBeenCalledTimes(1));
    expect(ipc.bridgeForget).toHaveBeenCalledWith({
      platform: 'kobo',
      base_url: 'https://kobo.example',
      account: 'analyst',
      remember: true,
    });
    expect(ipc.bridgeSetSecret).not.toHaveBeenCalled();
    expect(screen.getByText('Saved credentials forgotten.')).toBeInTheDocument();
  });

  it('odk_remember_defaults_off_and_kobo_defaults_on', async () => {
    const user = userEvent.setup();
    renderFlow({ desktop: true });

    await user.click(screen.getByRole('radio', { name: 'Server connection' }));
    expect(screen.getByRole('checkbox', { name: /Remember this secret/ })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'ODK Central' }));
    expect(screen.getByRole('checkbox', { name: /Remember this secret/ })).not.toBeChecked();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('forget_action_clears_saved_credentials_without_carrying_a_secret', async () => {
    const user = userEvent.setup();
    renderFlow({ desktop: true });
    await fillApiForm(user);
    await user.click(screen.getByRole('button', { name: 'List forms' }));
    expect(await screen.findByRole('radio', { name: /Household survey/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Forget saved credentials' }));

    await waitFor(() => expect(ipc.bridgeForget).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(ipc.bridgeForget.mock.calls)).not.toContain('secret-token');
    expect(screen.queryByRole('radio', { name: /Household survey/ })).not.toBeInTheDocument();
    expect(screen.getByText('Saved credentials forgotten.')).toBeInTheDocument();
  });
});
