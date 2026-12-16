// ODK project+form identity regression test (v1.2 Task 17b fix):
// xmlFormId is scoped to a project, so duplicate ids across projects
// must stay two selectable forms and the chosen FormRef must reach pull.
import type { ReactNode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BridgeInspection } from '../worker/api';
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

const first = {
  id: 'shared-xml-form-id',
  name: 'Shared survey',
  project_id: '1',
  version: 'v1',
};
const second = {
  id: 'shared-xml-form-id',
  name: 'Shared survey',
  project_id: '2',
  version: 'v1',
};

const inspection: BridgeInspection = {
  previewId: 'preview-odk',
  platform: 'odk',
  formName: 'odk.xlsx',
  exportName: 'submissions.zip',
  rootDataset: 'shared_survey',
  datasets: [{ name: 'shared_survey', rowCount: 1, contentHash: 'abc' }],
  links: [],
  key: { record: 'instanceID', event: null, instance: null },
  report: { entries: [], columns: [] },
};

beforeEach(() => {
  vi.clearAllMocks();
  dataApi.inspectBridge.mockResolvedValue(inspection);
  dataApi.diffBridge.mockResolvedValue({ unchanged: false, datasets: [] });
  dataApi.discardBridgePreview.mockResolvedValue(undefined);
  dataApi.cancelImport.mockResolvedValue(undefined);
  ipc.bridgeSetSecret.mockResolvedValue(undefined);
  ipc.bridgeListForms.mockResolvedValue([first, second]);
  ipc.bridgePull.mockResolvedValue({
    form_name: 'odk.xlsx',
    form_bytes: [1],
    export_name: 'submissions.zip',
    export_bytes: [2],
    row_count: 1,
  });
  ipc.bridgeForget.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe('ConnectFlow ODK form identity', () => {
  it('odk_same_form_id_in_two_projects_stays_distinct', async () => {
    const user = userEvent.setup();
    render(<ConnectFlow projectId="project-1" datasets={[]} desktop onCommitted={vi.fn()} />);

    await user.click(screen.getByRole('radio', { name: 'ODK Central' }));
    await user.click(screen.getByRole('radio', { name: 'Server connection' }));
    await user.type(screen.getByLabelText('Server URL'), 'https://odk.example.org');
    await user.type(screen.getByLabelText('Account'), 'analyst@example.org');
    await user.click(screen.getByRole('button', { name: 'List forms' }));

    const firstRadio = await screen.findByRole('radio', {
      name: 'Shared survey (v1) — Project 1',
    });
    const secondRadio = screen.getByRole('radio', {
      name: 'Shared survey (v1) — Project 2',
    });
    expect(firstRadio).toBeInTheDocument();
    expect(secondRadio).toBeInTheDocument();
    expect(firstRadio.getAttribute('value')).not.toBe(secondRadio.getAttribute('value'));

    await user.click(secondRadio);
    await user.click(screen.getByRole('button', { name: 'Pull form' }));

    await waitFor(() => expect(ipc.bridgePull).toHaveBeenCalledTimes(1));
    expect(ipc.bridgePull.mock.calls[0]![1]).toBe(second);
  });
});
