import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { dataFile, dataFileChoice } from './legacy-eptb';
import { resolveDataFileSelection } from './legacy-data-file';
import { planRefresh } from './legacy-refresh';
import type { Store, Tx } from '../store/types';

vi.mock('@import/epiora_import_wasm', () => ({
  default: vi.fn().mockResolvedValue(undefined),
  sha256: vi.fn(() => 'file-sha256'),
}));
vi.mock('@legacy/epiora_legacy_wasm', () => ({
  default: vi.fn().mockResolvedValue(undefined),
  legacyNew: vi.fn(() => ({ free: vi.fn() })),
  legacyPush: vi.fn(),
  legacyDetect: vi.fn(),
  legacyRefreshPlan: vi.fn(() => ({
    plan: { views: [] },
    project: {
      name: 'stored',
      legacy_id: 'x',
      source_format: 'ei7_access',
      views: [],
      datasets: [],
      links: [],
      programs: [],
      check_code: [],
      report: [],
    },
    snapshots: [],
  })),
}));
vi.mock('../legacy/mdb', () => ({
  openMdb: vi.fn(async () => ({
    format: () => 'JET4',
    tables: () => ['T'],
    batches: async function* () {
      yield new Uint8Array([0]);
    },
    close: vi.fn(),
  })),
}));

const DIR = '../fixtures/legacy/samples/ei7/CommunityHealthAssessment';
const NAMES = [
  'CommunityHealthAssessment.prj',
  'CommunityHealthAssessment.mdb',
  'albany_demogz.mdb',
  'ALBZCTA_region.prj',
  'Albany County Boundary_region.prj',
];

function fixture(name: string): { name: string; bytes: Uint8Array } {
  return { name, bytes: new Uint8Array(readFileSync(`${DIR}/${name}`)) };
}

function communityFiles(names = NAMES): { name: string; bytes: Uint8Array }[] {
  return names.map(fixture);
}

function refreshStore(fileName: string): Store {
  const store: Store = {
    query: async (sql: string) => {
      if (sql.includes('FROM legacy_projects')) {
        return [{
          project_id: 'p1',
          legacy_id: 'x',
          source_format: 'ei7_access',
          file_name: fileName,
          imported_at: '2026-12-02T00:00:00Z',
        }];
      }
      return [];
    },
    exec: async () => {},
    transaction: async <T>(fn: (tx: Tx) => Promise<T>) => fn(store),
    close: async () => {},
  };
  return store;
}

async function lastOpenedMdbBytes(): Promise<number[]> {
  const openMdb = vi.mocked((await import('../legacy/mdb')).openMdb);
  return Array.from(openMdb.mock.calls.at(-1)![0] as Uint8Array);
}

describe('dataFile', () => {
  it('picks CommunityHealthAssessment.mdb from the alphabetical five-file folder selection', () => {
    const alphabetical = [...NAMES].sort(
      new Intl.Collator(undefined, { sensitivity: 'base' }).compare,
    );
    expect(alphabetical.indexOf('albany_demogz.mdb')).toBeLessThan(
      alphabetical.indexOf('CommunityHealthAssessment.mdb'),
    );
    expect(dataFile(communityFiles(alphabetical)).name).toBe('CommunityHealthAssessment.mdb');
  });

  it('does not depend on the order of the selected files', () => {
    expect(dataFile(communityFiles([...NAMES].reverse())).name).toBe(
      'CommunityHealthAssessment.mdb',
    );
  });

  it('ignores ESRI projection .prj files', () => {
    const files = [
      fixture('ALBZCTA_region.prj'),
      fixture('Albany County Boundary_region.prj'),
      { name: 'survey.mdb', bytes: new Uint8Array([1]) },
      { name: 'other.mdb', bytes: new Uint8Array([2]) },
    ];
    expect(dataFile(files).name).toBe('survey.mdb');
  });

  it('does not let an ESRI .prj stem claim a non-project database', () => {
    const files = [
      fixture('albany_demogz.mdb'),
      { name: 'albany_demogz.prj', bytes: fixture('ALBZCTA_region.prj').bytes },
      fixture('CommunityHealthAssessment.prj'),
      fixture('CommunityHealthAssessment.mdb'),
    ];
    expect(dataFile(files).name).toBe('CommunityHealthAssessment.mdb');
  });

  it('matches the Epi Info project name attribute when the .prj file was renamed', () => {
    const renamed = fixture('CommunityHealthAssessment.prj');
    const files = [
      fixture('albany_demogz.mdb'),
      { ...renamed, name: 'renamed.prj' },
      fixture('CommunityHealthAssessment.mdb'),
    ];
    expect(dataFile(files).name).toBe('CommunityHealthAssessment.mdb');
  });

  it('uses a readable CollectedData connection file name', () => {
    const xml = `<Project name="Wrong"><CollectedData><Database connectionString="Provider=Microsoft.Jet.OLEDB.4.0;Data Source=C:\\data\\CommunityHealthAssessment.mdb" /></CollectedData></Project>`;
    const files = [
      fixture('albany_demogz.mdb'),
      { name: 'renamed.prj', bytes: new TextEncoder().encode(xml) },
      fixture('CommunityHealthAssessment.mdb'),
    ];
    expect(dataFile(files).name).toBe('CommunityHealthAssessment.mdb');
  });

  it('does not match a database basename as a substring of the connection file name', () => {
    const xml = `<Project name="Wrong"><CollectedData><Database connectionString="Provider=Microsoft.Jet.OLEDB.4.0;Data Source=C:\\data\\data.mdb" /></CollectedData></Project>`;
    const unrelated = { name: 'unrelated.mdb', bytes: new Uint8Array([1]) };
    const suffixOnly = { name: 'a.mdb', bytes: new Uint8Array([2]) };
    const choice = dataFileChoice([
      unrelated,
      suffixOnly,
      { name: 'renamed.prj', bytes: new TextEncoder().encode(xml) },
    ]);
    expect(choice).toMatchObject({ definitive: false, file: unrelated });
  });

  it('lets a .prj stem match win over a different connection-string match', () => {
    const xml = `<Project name="Wrong"><CollectedData><Database connectionString="Provider=Microsoft.Jet.OLEDB.4.0;Data Source=C:\\data\\other.mdb" /></CollectedData></Project>`;
    const stem = { name: 'stem.mdb', bytes: new Uint8Array([1]) };
    const other = { name: 'other.mdb', bytes: new Uint8Array([2]) };
    const choice = dataFileChoice([
      other,
      stem,
      { name: 'stem.prj', bytes: new TextEncoder().encode(xml) },
    ]);
    expect(choice).toMatchObject({ definitive: true, file: stem });
  });

  it('uses an exact connection-only file name match', () => {
    for (const key of ['Data Source', 'Filename']) {
      const xml = `<Project name="Wrong"><CollectedData><Database connectionString="Provider=Microsoft.Jet.OLEDB.4.0;${key}=C:\\data\\STORED.MDB" /></CollectedData></Project>`;
      const stored = { name: 'stored.mdb', bytes: new Uint8Array([1]) };
      const other = { name: 'other.mdb', bytes: new Uint8Array([2]) };
      const choice = dataFileChoice([
        other,
        stored,
        { name: 'renamed.prj', bytes: new TextEncoder().encode(xml) },
      ]);
      expect(choice).toMatchObject({ definitive: true, file: stored });
    }
  });

  it('leaves single-file input unchanged', () => {
    const only = { name: 'only.prj', bytes: new Uint8Array([1]) };
    expect(dataFile([only])).toBe(only);
  });
});

describe('resolveDataFileSelection', () => {
  it('resolves the five-file CommunityHealthAssessment selection for re-import', () => {
    const alphabetical = [...NAMES].sort(
      new Intl.Collator(undefined, { sensitivity: 'base' }).compare,
    );
    const resolution = resolveDataFileSelection(
      communityFiles(alphabetical),
      [],
      'CommunityHealthAssessment.mdb',
    );
    expect(resolution.kind).toBe('file');
    if (resolution.kind === 'file') {
      expect(resolution.file.name).toBe('CommunityHealthAssessment.mdb');
    }
  });

  it('uses the stored source file among several recognised layouts', () => {
    const wrong = { name: 'wrong.mdb', bytes: new Uint8Array([1]) };
    const stored = { name: 'stored.mdb', bytes: new Uint8Array([2]) };
    const resolution = resolveDataFileSelection([wrong, stored], [wrong, stored], 'stored.mdb');
    expect(resolution).toEqual({ kind: 'file', file: stored });
  });

  it('returns choices when several recognised layouts have no stored-source match', () => {
    const first = { name: 'first.mdb', bytes: new Uint8Array([1]) };
    const second = { name: 'second.mdb', bytes: new Uint8Array([2]) };
    const resolution = resolveDataFileSelection([first, second], [first, second], 'stored.mdb');
    expect(resolution).toEqual({ kind: 'choices', files: [first, second] });
  });

  it('returns unknown when no database has a recognised layout', () => {
    const first = { name: 'first.mdb', bytes: new Uint8Array([1]) };
    const second = { name: 'second.mdb', bytes: new Uint8Array([2]) };
    expect(resolveDataFileSelection([first, second], [], 'stored.mdb')).toEqual({
      kind: 'unknown',
      file: first,
    });
  });
});

describe('planRefresh data-file resolution', () => {
  it('resolves the five-file CommunityHealthAssessment selection to the project database', async () => {
    await planRefresh(refreshStore('CommunityHealthAssessment.mdb'), 'p1', communityFiles());
    expect(await lastOpenedMdbBytes()).toEqual(
      Array.from(fixture('CommunityHealthAssessment.mdb').bytes),
    );
  });

  it('uses the stored source file among several recognised databases', async () => {
    const wrong = { name: 'wrong.mdb', bytes: new Uint8Array([1]) };
    const stored = { name: 'stored.mdb', bytes: new Uint8Array([2]) };
    await planRefresh(refreshStore('stored.mdb'), 'p1', [wrong, stored]);
    expect(await lastOpenedMdbBytes()).toEqual([2]);
  });

  it('rejects several recognised databases when none is the stored source file', async () => {
    const first = { name: 'first.mdb', bytes: new Uint8Array([1]) };
    const second = { name: 'second.mdb', bytes: new Uint8Array([2]) };
    await expect(planRefresh(refreshStore('stored.mdb'), 'p1', [first, second])).rejects.toMatchObject({
      detail: 'reimport_source_ambiguous',
    });
  });
});
