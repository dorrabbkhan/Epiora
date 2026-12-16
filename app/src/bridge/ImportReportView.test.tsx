// Bridge import-report presentation tests (v1.2 Task 17b, spec §6.2
// and §7): the report accounts for every mapped field, linked child
// datasets are visible, and report-only select_multiple choice labels
// are shown without becoming row values.
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import type { BridgeDiff, BridgeInspection } from '../worker/api';
import { ImportReportView } from './ImportReportView';

export const inspectionFixture: BridgeInspection = {
  previewId: 'preview-1',
  platform: 'kobo',
  formName: 'kobo_v2.xlsx',
  exportName: 'export.xlsx',
  rootDataset: 'epiora_bridge_kobo',
  datasets: [
    { name: 'epiora_bridge_kobo', rowCount: 12, contentHash: 'abc123' },
    { name: 'members', rowCount: 20, contentHash: 'def456' },
  ],
  links: [
    {
      parent: 'epiora_bridge_kobo',
      child: 'members',
      parent_key: ['_index'],
      child_key: ['_parent_index'],
      kind: 'repeat_group',
    },
  ],
  key: { record: '_uuid', event: null, instance: null },
  report: {
    entries: [
      {
        kind: 'shape',
        dataset: 'members',
        item: 'members',
        message: 'repeat group emitted as a linked child dataset',
      },
    ],
    columns: [
      {
        table: 'Epiora bridge test (Kobo)',
        dataset: 'epiora_bridge_kobo',
        column: 'symptoms/rash',
        action: 'select_multiple_detail',
        target: 'symptoms__rash',
      },
    ],
    value_labels: {
      epiora_bridge_kobo: {
        symptoms: { rash: 'Rash' },
      },
    },
  },
};

afterEach(cleanup);

describe('ImportReportView', () => {
  it('import_report_lists_datasets_links_entries_and_choice_labels', () => {
    render(<ImportReportView inspection={inspectionFixture} diff={null} />);

    expect(screen.getByRole('heading', { name: 'Import report' })).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: 'Datasets to import' })).toHaveTextContent(
      'epiora_bridge_kobo',
    );
    expect(screen.getByRole('grid', { name: 'Datasets to import' })).toHaveTextContent('12');
    expect(screen.getByRole('grid', { name: 'Linked datasets' })).toHaveTextContent('members');
    expect(screen.getByText('repeat group emitted as a linked child dataset')).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: 'Column mapping' })).toHaveTextContent(
      'select_multiple_detail',
    );
    expect(screen.getByRole('grid', { name: 'Choice labels' })).toHaveTextContent('Rash');
  });

  it('import_report_shows_repull_diff_counts_and_schema_changes', () => {
    const diff: BridgeDiff = {
      unchanged: false,
      datasets: [
        {
          name: 'epiora_bridge_kobo',
          datasetId: 'root-1',
          status: 'changed',
          added: 1,
          removed: 0,
          changed: 2,
          schema: {
            added_columns: ['height'],
            removed_columns: [],
            type_changes: [],
          },
          unchanged: false,
          samples: {
            height: [
              { record_id: '"uuid-1"', row: 0, field: 'height', old: 160, new: 165 },
            ],
          },
        },
      ],
    };
    render(<ImportReportView inspection={inspectionFixture} diff={diff} />);

    expect(screen.getByRole('grid', { name: 'Re-pull changes' })).toHaveTextContent('1 added');
    expect(screen.getByRole('grid', { name: 'Re-pull changes' })).toHaveTextContent('2 changed');
    expect(screen.getByRole('grid', { name: 'Re-pull changes' })).toHaveTextContent(
      'Added columns: height',
    );
    expect(screen.getByText('Sample changes in epiora_bridge_kobo')).toBeInTheDocument();
    expect(screen.getByText(/uuid-1: 160 → 165/)).toBeInTheDocument();
  });

  it('report_tables_are_in_labelled_keyboard_scroll_regions', () => {
    const diff: BridgeDiff = {
      unchanged: false,
      datasets: [
        {
          name: 'epiora_bridge_kobo',
          datasetId: 'root-1',
          status: 'changed',
          added: 0,
          removed: 0,
          changed: 1,
          schema: { added_columns: [], removed_columns: [], type_changes: [] },
          unchanged: false,
          samples: {},
        },
      ],
    };
    render(<ImportReportView inspection={inspectionFixture} diff={diff} />);

    const grids = screen.getAllByRole('grid');
    expect(grids).toHaveLength(6);
    for (const grid of grids) {
      const label = grid.getAttribute('aria-label');
      expect(label).not.toBeNull();
      const region = grid.closest('[role="region"]');
      expect(region).not.toBeNull();
      expect(region).toHaveAttribute('tabindex', '0');
      expect(region).toHaveAccessibleName(label!);
    }
  });

  it('unchanged_repull_report_says_no_version_will_be_created', () => {
    render(
      <ImportReportView
        inspection={inspectionFixture}
        diff={{ unchanged: true, datasets: [] }}
      />,
    );

    expect(screen.getByText(/no new version will be created/i)).toBeInTheDocument();
  });
});
