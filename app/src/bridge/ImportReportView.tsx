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
import type { ConnectBusy } from './SourcePicker';
import { ReportSamples } from './ReportSamples';
import { ReportTable } from './ReportTable';
import { bridgeT } from './strings';
import reportStyles from './report.module.css';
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
  return (
    <section className={styles.section} aria-labelledby="bridge-report-heading">
      <h2 id="bridge-report-heading">{bridgeT.reportTitle}</h2>
      <p>{bridgeT.reportIntro}</p>

      {diff?.unchanged === true && <p>{bridgeT.unchanged}</p>}
      {diff !== null && diff.datasets.length > 0 && (
        <ReportTable label={bridgeT.diffCaption}>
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
        </ReportTable>
      )}
      <ReportSamples diff={diff} />

      <ReportTable label={bridgeT.datasetsCaption}>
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
              <Cell className={reportStyles.hash ?? ''}>{dataset.contentHash}</Cell>
            </Row>
          )}
        </TableBody>
      </ReportTable>

      {linkRows.length > 0 && (
        <ReportTable label={bridgeT.linksCaption}>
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
        </ReportTable>
      )}

      {entries.length === 0 ? (
        <p>{bridgeT.noEntries}</p>
      ) : (
        <ReportTable label={bridgeT.entriesCaption}>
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
        </ReportTable>
      )}

      {columns.length > 0 && (
        <ReportTable label={bridgeT.columnsCaption}>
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
        </ReportTable>
      )}

      {valueLabels.length > 0 && (
        <ReportTable label={bridgeT.valueLabelsCaption}>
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
        </ReportTable>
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
