import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RunRecord } from '../../worker/api';
import { t } from '../../ui/strings';
import labelsJson from '../../../../fixtures/ei7/labels.json';
import { parseEi7Html, type Labels } from './ei7-parse';
import { compareOutputs, matchOutputRuns } from './OwnOutput';

const labels = labelsJson as Labels;
const SELECT_SORT_HTML = join(process.cwd(), '..', 'fixtures', 'ei7', 'v11', 'select_sort.html');

function selectSortFreqOutputs() {
  const html = readFileSync(SELECT_SORT_HTML, 'utf8');
  return parseEi7Html(html, labels).filter((output) => output.command === 'FREQ MASHEDPOTA');
}

function freqRun(id: string, total: number, missing = 0): RunRecord {
  return {
    id,
    projectId: 'project',
    datasetId: 'dataset',
    version: 1,
    procedure: 'freq',
    command: 'FREQ MASHEDPOTA',
    result: {
      tables: [{
        variable: 'MASHEDPOTA',
        labels: [],
        total,
        missing,
        categories: [],
      }],
    },
  } as unknown as RunRecord;
}

describe('own-output occurrence matching', () => {
  it('pairs each repeated select_sort FREQ section with a distinct run in order', () => {
    const outputs = selectSortFreqOutputs();
    expect(outputs).toHaveLength(4);
    const runs = [freqRun('run-1', 74), freqRun('run-2', 37), freqRun('run-3', 37), freqRun('run-4', 1, 1)];

    const matches = matchOutputRuns(outputs, runs);

    expect(matches.map((run) => run?.id)).toEqual(['run-1', 'run-2', 'run-3', 'run-4']);
    expect(new Set(matches.map((run) => run?.id)).size).toBe(4);
  });

  it('reports every section as not matched when the output and run counts differ', () => {
    const outputs = selectSortFreqOutputs();
    const result = compareOutputs(outputs, outputs.slice(0, 3).map((_, i) => freqRun(`run-${i}`, 37)), 'select_sort.html');

    expect(result.rows).toHaveLength(4);
    expect(result.rows.map((row) => row.status)).toEqual(['missing', 'missing', 'missing', 'missing']);
    expect(result.rows.map((row) => t.report[row.status])).toEqual([
      'Not matched',
      'Not matched',
      'Not matched',
      'Not matched',
    ]);
  });

  it('does not pair a command shared by two saved programs', () => {
    const output = selectSortFreqOutputs()[0]!;
    const result = compareOutputs(
      [output],
      [freqRun('shared-run', 74)],
      'select_sort.html',
      new Set(['FREQ MASHEDPOTA']),
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.status).toBe('missing');
  });
});

describe('own-output FREQ display mapping', () => {
  it('shows the select_sort missing-only Total as Equal after the EI7 display mapping', () => {
    const emptySection = selectSortFreqOutputs()[3];
    expect(emptySection).toBeDefined();
    const engineInScopeTotalIsOne = freqRun('missing-only', 1, 1);

    const result = compareOutputs([emptySection!], [engineInScopeTotalIsOne], 'select_sort.html');

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      label: 'Total Frequency',
      ei7Text: '0',
      epioraText: '0',
      status: 'equal',
    });
    expect(t.report[result.rows[0]!.status]).toBe('Equal');
  });
});
