import type { BridgeDiff } from '../worker/api';
import { canonicalJson, parseCanonicalJson } from '../worker/canonical-json';
import { bridgeT } from './strings';
import importStyles from '../ui/screens/import/import.module.css';
import reportStyles from './report.module.css';

interface SampleChange {
  record_id: string;
  old: unknown;
  new: unknown;
}

function isSampleChange(value: unknown): value is SampleChange {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as { record_id?: unknown; old?: unknown; new?: unknown };
  return typeof row.record_id === 'string' && 'old' in row && 'new' in row;
}

function sampleFields(samples: Record<string, unknown[]>) {
  return Object.entries(samples)
    .map(([field, changes]) => ({ field, changes: changes.filter(isSampleChange) }))
    .filter(({ changes }) => changes.length > 0);
}

function sampleValue(value: unknown): string {
  if (value === null) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'object') return canonicalJson(value);
  return String(value);
}

function sampleRecordId(id: string): string {
  return id
    .split('\u0000')
    .map((part) => {
      try {
        return sampleValue(parseCanonicalJson(part));
      } catch {
        return part;
      }
    })
    .join(' + ');
}

export function ReportSamples({ diff }: { diff: BridgeDiff | null }) {
  const sampleDatasets = (diff?.datasets ?? [])
    .map((dataset) => ({ name: dataset.name, fields: sampleFields(dataset.samples) }))
    .filter((dataset) => dataset.fields.length > 0);
  if (sampleDatasets.length === 0) return null;

  return (
    <>
      {sampleDatasets.map((dataset) => (
        <div key={`samples-${dataset.name}`} className={importStyles.section}>
          <h3>{bridgeT.sampleDatasetTitle(dataset.name)}</h3>
          {dataset.fields.map(({ field, changes }) => (
            <div key={`${dataset.name}-${field}`} className={importStyles.stage}>
              <p className={importStyles.warning}>{field}</p>
              <ul>
                {changes.map((change, index) => (
                  <li key={`${change.record_id}-${index}`} className={reportStyles.sampleChange}>
                    {sampleRecordId(change.record_id)}: {sampleValue(change.old)} → {sampleValue(change.new)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
