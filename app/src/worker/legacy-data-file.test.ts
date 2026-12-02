import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dataFile } from './legacy-eptb';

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

  it('leaves single-file input unchanged', () => {
    const only = { name: 'only.prj', bytes: new Uint8Array([1]) };
    expect(dataFile([only])).toBe(only);
  });
});
