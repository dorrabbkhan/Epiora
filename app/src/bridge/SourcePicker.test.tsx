// Connect source-picker component tests (v1.2 Task 17b, spec §7):
// file import is the only browser method, while desktop also offers
// the credentialed API path; refresh targets are existing bridge roots.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bridgeTargets, SourcePicker, type SourceSelection } from './SourcePicker';

const baseSelection: SourceSelection = {
  platform: 'kobo',
  method: 'file',
  targetDatasetId: null,
};

function renderPicker({
  desktop = false,
  selection = baseSelection,
  targets = [],
  onChange = vi.fn(),
}: {
  desktop?: boolean;
  selection?: SourceSelection;
  targets?: { id: string; name: string; currentVersion: number }[];
  onChange?: (selection: SourceSelection) => void;
} = {}) {
  render(
    <SourcePicker
      selection={selection}
      targets={targets}
      desktop={desktop}
      busy={false}
      onChange={onChange}
    />,
  );
  return onChange;
}

afterEach(cleanup);

describe('SourcePicker', () => {
  it('browser_source_picker_offers_export_files_only', () => {
    renderPicker({ desktop: false });

    expect(screen.getByRole('radio', { name: 'KoboToolbox' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Export files' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Server connection' })).not.toBeInTheDocument();
    expect(screen.getByText(/browser app reads export files only/i)).toBeInTheDocument();
  });

  it('desktop_source_picker_offers_server_connection', async () => {
    const user = userEvent.setup();
    const onChange = renderPicker({ desktop: true });

    await user.click(screen.getByRole('radio', { name: 'Server connection' }));

    expect(onChange).toHaveBeenLastCalledWith({ ...baseSelection, method: 'api' });
  });


  it('bridge_targets_include_only_matching_platform_roots', () => {
    const dataset = (
      id: string,
      name: string,
      platform: string,
      rootDataset: string,
    ) => ({
      id,
      projectId: 'project-1',
      name,
      key: null,
      settings: { source: 'bridge', platform, dataset: name, rootDataset },
      currentVersion: 1,
      createdAt: 'now',
    });
    const rows = [
      dataset('root', 'epiora_bridge_kobo', 'kobo', 'epiora_bridge_kobo'),
      dataset('child', 'members', 'kobo', 'epiora_bridge_kobo'),
      dataset('odk-root', 'odk_root', 'odk', 'odk_root'),
    ] as unknown as Parameters<typeof bridgeTargets>[0];

    expect(bridgeTargets(rows, 'kobo').map((row) => row.id)).toEqual(['root']);
  });

  it('source_picker_chooses_platform_and_refresh_target', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    function StatefulPicker() {
      const [selection, setSelection] = useState(baseSelection);
      return (
        <SourcePicker
          selection={selection}
          targets={[{ id: 'root-1', name: 'epiora_bridge_kobo', currentVersion: 2 }]}
          desktop={false}
          busy={false}
          onChange={(next) => {
            onChange(next);
            setSelection(next);
          }}
        />
      );
    }
    render(<StatefulPicker />);

    await user.click(screen.getByRole('radio', { name: 'Update epiora_bridge_kobo (v2)' }));
    expect(onChange).toHaveBeenLastCalledWith({
      ...baseSelection,
      targetDatasetId: 'root-1',
    });

    await user.click(screen.getByRole('radio', { name: 'ODK Central' }));
    expect(onChange).toHaveBeenLastCalledWith({
      ...baseSelection,
      platform: 'odk',
      targetDatasetId: null,
    });
  });
});
