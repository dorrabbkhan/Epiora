// Presentational collection-bridge import report (v1.2 Task 17b,
// spec §6.2/§7). It renders mapper metadata only — schema, links,
// report entries and choice labels — never whole source rows or
// credentials; re-pull samples are the worker's bounded scalar diff.
import { Link } from '@tanstack/react-router';
import {
  Button,
  Cell,
  Column,
  Row,
  Table,
  TableBody,
  TableHeader,
  Checkbox,
  Label,
  ProgressBar,
} from '../ui/components';
import type {
  BridgeCommitResult,
  BridgeDiff,
  BridgeInspection,
  ImportProgress,
} from '../worker/api';
import type { SchemaChanges } from '../worker/bridge-types';
import { canonicalJson, parseCanonicalJson } from '../worker/canonical-json';
import type { ConnectBusy } from './SourcePicker';
import { bridgeT } from './strings';
import styles from '../ui/screens/import/import.module.css';

function objectRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is Record<string, unknown> =>
      typeof row === 'object' && row !== null && !Array.isArray(row),
  );
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function reportRows(report: Record<string, unknown>, key: 'entries' | 'columns') {
  return objectRows(report[key]).map((row, index) => ({
    id: `${key}-${index}`,
    kind: text(row.kind),
    dataset: text(row.dataset),
    item: text(row.item),
    message: text(row.message),
    table: text(row.table),
    column: text(row.column),
    action: text(row.action),
    target: text(row.target),
  }));
}

function valueLabelRows(report: Record<string, unknown>) {
  const labels = report.value_labels;
  if (typeof labels !== 'object' || labels === null || Array.isArray(labels)) return [];
  const rows: { id: string; dataset: string; field: string; code: string; label: string }[] = [];
  for (const [dataset, fieldsValue] of Object.entries(labels)) {
    if (typeof fieldsValue !== 'object' || fieldsValue === null || Array.isArray(fieldsValue)) continue;
    for (const [field, codesValue] of Object.entries(fieldsValue)) {
      if (typeof codesValue !== 'object' || codesValue === null || Array.isArray(codesValue)) continue;
      for (const [code, labelValue] of Object.entries(codesValue)) {
        rows.push({
          id: `${dataset}-${field}-${code}`,
          dataset,
          field,
          code,
          label: text(labelValue),
        });
      }
    }
  }
  return rows;
}

function schemaParts(schema: SchemaChanges): string[] {
  const parts: string[] = [];
  if (schema.added_columns.length > 0) parts.push(bridgeT.addedColumns(schema.added_columns));
  if (schema.removed_columns.length > 0) parts.push(bridgeT.removedColumns(schema.removed_columns));
  if (schema.type_changes.length > 0) parts.push(bridgeT.typeChanges(schema.type_changes));
  return parts;
}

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

export function ImportReportView({
  inspection,
  diff,
}: {
  inspection: BridgeInspection;
  diff: BridgeDiff | null;
}) {
  const entries = reportRows(inspection.report, 'entries');
  const columns = reportRows(inspection.report, 'columns');
  const valueLabels = valueLabelRows(inspection.report);
  const datasetRows = inspection.datasets.map((dataset) => ({ ...dataset, id: dataset.name }));
  const linkRows = inspection.links.map((link, index) => ({ ...link, id: `link-${index}` }));
  const diffRows = (diff?.datasets ?? []).map((dataset) => ({
    ...dataset,
    id: dataset.datasetId ?? `new-${dataset.name}`,
    counts: [
      bridgeT.addedCount(dataset.added),
      bridgeT.removedCount(dataset.removed),
      bridgeT.changedCount(dataset.changed),
    ].join(', '),
    schema: schemaParts(dataset.schema).join('; '),
  }));
  const sampleDatasets = (diff?.datasets ?? [])
    .map((dataset) => ({ name: dataset.name, fields: sampleFields(dataset.samples) }))
    .filter((dataset) => dataset.fields.length > 0);

  return (
    <section className={styles.section} aria-labelledby="bridge-report-heading">
      <h2 id="bridge-report-heading">{bridgeT.reportTitle}</h2>
      <p>{bridgeT.reportIntro}</p>

      {diff?.unchanged === true && <p>{bridgeT.unchanged}</p>}
      {diff !== null && diff.datasets.length > 0 && (
        <Table caption={bridgeT.diffCaption} aria-label={bridgeT.diffCaption}>
          <TableHeader>
            <Column isRowHeader>{bridgeT.datasetColumn}</Column>
            <Column>{bridgeT.statusColumn}</Column>
            <Column>{bridgeT.rowChangesColumn}</Column>
            <Column>{bridgeT.schemaColumn}</Column>
          </TableHeader>
          <TableBody items={diffRows}>
            {(dataset) => (
              <Row id={dataset.id}>
                <Cell>{dataset.name}</Cell>
                <Cell>{dataset.status}</Cell>
                <Cell>{dataset.counts}</Cell>
                <Cell>{dataset.schema}</Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      )}
      {sampleDatasets.map((dataset) => (
        <div key={`samples-${dataset.name}`} className={styles.section}>
          <h3>{bridgeT.sampleDatasetTitle(dataset.name)}</h3>
          {dataset.fields.map(({ field, changes }) => (
            <div key={`${dataset.name}-${field}`} className={styles.stage}>
              <p className={styles.warning}>{field}</p>
              <ul>
                {changes.map((change, index) => (
                  <li key={`${change.record_id}-${index}`}>
                    {sampleRecordId(change.record_id)}: {sampleValue(change.old)} → {sampleValue(change.new)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}

      <Table caption={bridgeT.datasetsCaption} aria-label={bridgeT.datasetsCaption}>
        <TableHeader>
          <Column isRowHeader>{bridgeT.datasetColumn}</Column>
          <Column>{bridgeT.rowsColumn}</Column>
          <Column>{bridgeT.hashColumn}</Column>
        </TableHeader>
        <TableBody items={datasetRows}>
          {(dataset) => (
            <Row id={dataset.id}>
              <Cell>{dataset.name}</Cell>
              <Cell>{dataset.rowCount}</Cell>
              <Cell>{dataset.contentHash}</Cell>
            </Row>
          )}
        </TableBody>
      </Table>

      {linkRows.length > 0 && (
        <Table caption={bridgeT.linksCaption} aria-label={bridgeT.linksCaption}>
          <TableHeader>
            <Column isRowHeader>{bridgeT.parentColumn}</Column>
            <Column>{bridgeT.childColumn}</Column>
            <Column>{bridgeT.parentKeyColumn}</Column>
            <Column>{bridgeT.childKeyColumn}</Column>
            <Column>{bridgeT.linkKindColumn}</Column>
          </TableHeader>
          <TableBody items={linkRows}>
            {(link) => (
              <Row id={link.id}>
                <Cell>{link.parent}</Cell>
                <Cell>{link.child}</Cell>
                <Cell>{link.parent_key.join(', ')}</Cell>
                <Cell>{link.child_key.join(', ')}</Cell>
                <Cell>{link.kind}</Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      )}

      {entries.length === 0 ? (
        <p>{bridgeT.noEntries}</p>
      ) : (
        <Table caption={bridgeT.entriesCaption} aria-label={bridgeT.entriesCaption}>
          <TableHeader>
            <Column isRowHeader>{bridgeT.kindColumn}</Column>
            <Column>{bridgeT.datasetColumn}</Column>
            <Column>{bridgeT.itemColumn}</Column>
            <Column>{bridgeT.messageColumn}</Column>
          </TableHeader>
          <TableBody items={entries}>
            {(entry) => (
              <Row id={entry.id}>
                <Cell>{entry.kind}</Cell>
                <Cell>{entry.dataset}</Cell>
                <Cell>{entry.item}</Cell>
                <Cell>{entry.message}</Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      )}

      {columns.length > 0 && (
        <Table caption={bridgeT.columnsCaption} aria-label={bridgeT.columnsCaption}>
          <TableHeader>
            <Column isRowHeader>{bridgeT.tableColumn}</Column>
            <Column>{bridgeT.datasetColumn}</Column>
            <Column>{bridgeT.columnColumn}</Column>
            <Column>{bridgeT.actionColumn}</Column>
            <Column>{bridgeT.targetColumn}</Column>
          </TableHeader>
          <TableBody items={columns}>
            {(column) => (
              <Row id={column.id}>
                <Cell>{column.table}</Cell>
                <Cell>{column.dataset}</Cell>
                <Cell>{column.column}</Cell>
                <Cell>{column.action}</Cell>
                <Cell>{column.target}</Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      )}

      {valueLabels.length > 0 && (
        <Table caption={bridgeT.valueLabelsCaption} aria-label={bridgeT.valueLabelsCaption}>
          <TableHeader>
            <Column isRowHeader>{bridgeT.datasetColumn}</Column>
            <Column>{bridgeT.fieldColumn}</Column>
            <Column>{bridgeT.codeColumn}</Column>
            <Column>{bridgeT.labelColumn}</Column>
          </TableHeader>
          <TableBody items={valueLabels}>
            {(label) => (
              <Row id={label.id}>
                <Cell>{label.dataset}</Cell>
                <Cell>{label.field}</Cell>
                <Cell>{label.code}</Cell>
                <Cell>{label.label}</Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

export function ImportReviewActions({
  unchanged,
  schemaChanges,
  acceptSchema,
  busy,
  progress,
  error,
  onAcceptSchema,
  onCommit,
  onCancel,
  onStartOver,
}: {
  unchanged: boolean;
  schemaChanges: boolean;
  acceptSchema: boolean;
  busy: ConnectBusy;
  progress: ImportProgress | null;
  error: string | null;
  onAcceptSchema: (accept: boolean) => void;
  onCommit: () => void;
  onCancel: () => void;
  onStartOver: () => void;
}) {
  return (
    <section className={styles.section}>
      {error !== null && (
        <div role="alert">
          <p>{error}</p>
        </div>
      )}
      {schemaChanges && <p>{bridgeT.schemaNeedsAcceptance}</p>}
      {schemaChanges && (
        <Checkbox isSelected={acceptSchema} onChange={onAcceptSchema} isDisabled={busy !== null}>
          {bridgeT.acceptSchema}
        </Checkbox>
      )}
      {busy === 'import' && progress !== null && (
        <ProgressBar
          aria-label={bridgeT.importing}
          value={progress.total === 0 ? 0 : (progress.done / progress.total) * 100}
          maxValue={100}
        >
          <Label>{bridgeT.importing}</Label>
        </ProgressBar>
      )}
      <div className={styles.actions}>
        {!unchanged && (
          <Button
            onPress={onCommit}
            isDisabled={busy !== null || (schemaChanges && !acceptSchema)}
          >
            {busy === 'import' ? bridgeT.importing : bridgeT.import}
          </Button>
        )}
        {busy === 'import' ? (
          <Button onPress={onCancel}>{bridgeT.cancelImport}</Button>
        ) : (
          <Button onPress={onStartOver}>{bridgeT.startOver}</Button>
        )}
      </div>
    </section>
  );
}

export function ImportDone({
  projectId,
  result,
}: {
  projectId: string;
  result: BridgeCommitResult;
}) {
  return (
    <section className={styles.section}>
      <h2>{bridgeT.doneTitle}</h2>
      <p>
        {result.unchanged
          ? bridgeT.doneNoVersion
          : result.versions.length === 0
            ? bridgeT.doneMetadataOnly
            : bridgeT.versionsWritten(result.versions.length)}
      </p>
      <div className={styles.actions}>
        <Link
          to="/p/$project/d/$dataset"
          params={{ project: projectId, dataset: result.rootDatasetId }}
        >
          {bridgeT.viewDataset}
        </Link>
        <Link to="/p/$project" params={{ project: projectId }}>
          {bridgeT.backToProject}
        </Link>
      </div>
    </section>
  );
}
