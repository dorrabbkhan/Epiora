// Shared legacy data-file resolution (v1.1 Task 23, plan R3): the
// pure `.prj` choice comes first; only an unresolved multi-database
// selection pays for layout probes. Import and re-import share this
// resolver so refresh cannot silently fall back to the first database.

import type { Legacy } from './engines';
import {
  dataFileChoice,
  pushFile,
  type DataFileChoice,
  type NamedBytes,
} from './legacy-eptb';

export type DataFileResolution =
  | { kind: 'file'; file: NamedBytes }
  | { kind: 'choices'; files: NamedBytes[] }
  | { kind: 'unknown'; file: NamedBytes };

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function preferredMatch(
  recognised: NamedBytes[],
  preferredSourceName: string | undefined,
): NamedBytes | undefined {
  if (preferredSourceName === undefined || preferredSourceName === '') return undefined;
  const wanted = baseName(preferredSourceName).toLowerCase();
  return recognised.find((file) => baseName(file.name).toLowerCase() === wanted);
}

function resolveChoice(
  choice: DataFileChoice,
  recognised: NamedBytes[],
  preferredSourceName?: string,
): DataFileResolution {
  if (choice.definitive || choice.databases.length <= 1) {
    return { kind: 'file', file: choice.file };
  }
  if (recognised.length === 1) return { kind: 'file', file: recognised[0]! };
  if (recognised.length > 1) {
    const preferred = preferredMatch(recognised, preferredSourceName);
    if (preferred !== undefined) return { kind: 'file', file: preferred };
    return { kind: 'choices', files: recognised };
  }
  return { kind: 'unknown', file: choice.file };
}

/** Applies the shared selection semantics after the caller supplies
 *  the recognised-layout probe result. Exported for the pure unit
 *  tests; production callers use `resolveDataFile`. */
export function resolveDataFileSelection(
  files: NamedBytes[],
  recognised: NamedBytes[],
  preferredSourceName?: string,
): DataFileResolution {
  return resolveChoice(dataFileChoice(files), recognised, preferredSourceName);
}

/** Probes each database in an unresolved multi-database selection.
 *  `legacyDetect` is the crate's layout oracle; a file that cannot be
 *  read or has no recognised layout simply is not a project candidate. */
async function recognisedDataFiles(
  leg: Legacy,
  candidates: NamedBytes[],
  codePage?: string,
): Promise<NamedBytes[]> {
  const recognised: NamedBytes[] = [];
  for (const file of candidates) {
    const probe = leg.legacyNew();
    try {
      await pushFile(leg, probe, file.name, file.bytes, codePage);
      leg.legacyDetect(probe);
      recognised.push(file);
    } catch {
      // Not a readable, recognised Epi Info project database.
    } finally {
      probe.free();
    }
  }
  return recognised;
}

/** Resolves the database bytes for a legacy import or re-import.
 *  `preferredSourceName` is the re-imported project's stored source
 *  file: it disambiguates several recognised layouts without letting
 *  re-import silently choose a different database. */
export async function resolveDataFile(
  leg: Legacy,
  files: NamedBytes[],
  codePage?: string,
  preferredSourceName?: string,
): Promise<DataFileResolution> {
  const choice = dataFileChoice(files);
  if (choice.definitive || choice.databases.length <= 1) {
    return resolveChoice(choice, [], preferredSourceName);
  }
  const recognised = await recognisedDataFiles(leg, choice.databases, codePage);
  return resolveChoice(choice, recognised, preferredSourceName);
}
