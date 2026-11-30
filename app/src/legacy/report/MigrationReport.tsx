// Migration report screen (v1.1 plan Task 17, spec §6.2/§7.3): import
// facts, saved-program support, validation links, optional own-output
// comparison and a self-contained HTML download.

import { useCallback, useId, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../ui/components';
import { dataApi } from '../../worker/client';
import type { Program } from '../../worker/api';
import { loadValidationData, type ValidationEntry } from '../../validation/data';
import { t } from '../../ui/strings';
import { OwnOutput } from './OwnOutput';
import {
  renderReportHtml,
  type MigrationReportData,
  type OwnOutputResult,
  type ProgramSummary,
  type ValidationSection,
} from './report-html';
import styles from '../legacy.module.css';

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function variantName(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null) return Object.keys(value)[0] ?? null;
  return null;
}

const MANAGE_NAMES: Record<string, string> = {
  select: 'SELECT',
  cancel_select: 'CANCEL SELECT',
  sort: 'SORT',
  cancel_sort: 'CANCEL SORT',
  cancel_read: 'CANCEL READ',
  define: 'DEFINE',
  define_expr: 'DEFINE',
  undefine: 'UNDEFINE',
  assign: 'ASSIGN',
  if: 'IF',
  recode: 'RECODE',
  merge: 'MERGE',
  relate: 'RELATE',
  delete_records: 'DELETE',
  undelete: 'UNDELETE',
  delete_variables: 'DELETE VARIABLES',
  keyvars: 'KEYVARS',
  set: 'SET',
  summarize: 'SUMMARIZE',
};

function actionCommand(action: unknown): { line: number; name: string; unsupported: boolean } | null {
  if (typeof action !== 'object' || action === null) return null;
  const a = action as Record<string, unknown>;
  const unsupported = a.unsupported as { line?: unknown; command?: unknown } | undefined;
  if (unsupported !== undefined) {
    return {
      line: Number(unsupported.line ?? 0),
      name: String(unsupported.command ?? '').toUpperCase(),
      unsupported: true,
    };
  }
  const simple: [string, string][] = [
    ['procedure', 'name'],
    ['read', ''],
    ['write', ''],
    ['list', ''],
  ];
  for (const [key, nameField] of simple) {
    const node = a[key] as Record<string, unknown> | undefined;
    if (node !== undefined) {
      const name = nameField === '' ? key.toUpperCase() : String(node[nameField] ?? key).toUpperCase();
      return { line: Number(node.line ?? 0), name, unsupported: false };
    }
  }
  const note = a.note as { line?: unknown; text?: unknown } | undefined;
  if (note !== undefined) {
    const word = String(note.text ?? '').trim().split(/\s+/)[0] ?? '';
    return { line: Number(note.line ?? 0), name: word.toUpperCase(), unsupported: false };
  }
  const manage = a.manage as { line?: unknown; command?: unknown } | undefined;
  if (manage !== undefined) {
    const variant = variantName(manage.command);
    const name = variant === null ? 'MANAGE' : (MANAGE_NAMES[variant] ?? variant.replace(/_/g, ' ').toUpperCase());
    return { line: Number(manage.line ?? 0), name, unsupported: false };
  }
  return null;
}

function programInventory(
  actions: unknown[],
  warnings: { line: number; command: string }[],
): { supported: string[]; unsupported: string[] } {
  const warningLines = new Set(warnings.map((w) => w.line));
  const supported: string[] = [];
  const unsupported: string[] = [];
  for (const action of actions) {
    const command = actionCommand(action);
    if (command === null || command.name === '') continue;
    (command.unsupported || warningLines.has(command.line) ? unsupported : supported).push(command.name);
  }
  return { supported: unique(supported), unsupported: unique(unsupported) };
}

function validationSections(
  programs: ProgramSummary[],
  entries: ValidationEntry[],
): ValidationSection[] {
  const prefixes: Record<string, string[]> = {
    FREQ: ['freq.'],
    TABLES: ['two_by_two.', 'stratified_two_by_two.', 'rxc.'],
    MEANS: ['means.'],
  };
  const used = unique(programs.flatMap((p) => p.supported)).filter((name) => name in prefixes);
  return used.map((command) => ({
    command,
    entries: entries
      .filter((entry) => (prefixes[command] ?? []).some((prefix) => entry.id.startsWith(prefix)))
      .map((entry) => ({
        id: entry.id,
        method: entry.method,
        references: Object.values(entry.references ?? {}).filter(Boolean).join(' · ') || t.validation.notAvailable,
        worstError: entry.worst_error === undefined || entry.worst_error === null
          ? t.validation.notAvailable
          : String(entry.worst_error),
      })),
  }));
}

async function loadReport(projectId: string): Promise<MigrationReportData & { programsRaw: Program[] }> {
  const legacy = await dataApi.getLegacyProject(projectId);
  if (legacy === null) throw new Error(t.report.notLegacy);
  const [stored, datasets, programs, validation, legacyVersions] = await Promise.all([
    dataApi.getMigrationReport(projectId),
    dataApi.listDatasets(projectId),
    dataApi.listPrograms(projectId),
    loadValidationData(),
    dataApi.listLegacyImportVersions(projectId),
  ]);
  const entries = JSON.parse(stored?.json ?? '[]') as MigrationReportData['entries'];
  const importedVersions = new Map(legacyVersions.map((v) => [v.datasetId, v.version]));
  const views = [] as MigrationReportData['views'];
  for (const dataset of datasets) {
    const version = importedVersions.get(dataset.id);
    if (version === undefined) continue;
    const [versions, columns] = await Promise.all([
      dataApi.listVersions(dataset.id),
      dataApi.getVersionColumns(dataset.id, version),
    ]);
    views.push({
      name: dataset.name,
      records: versions.find((v) => v.version === version)?.rowCount ?? 0,
      fields: columns.map((c) => ({
        name: c.name,
        legacyType: c.legacyType ?? t.register.notAvailable,
        type: c.type,
      })),
    });
  }
  const programSummaries: ProgramSummary[] = [];
  for (const program of programs) {
    try {
      const [check, actions] = await Promise.all([
        dataApi.checkProgram(program.text, projectId),
        dataApi.planProgram(program.text, projectId),
      ]);
      programSummaries.push({ name: program.name, ...programInventory(actions, check.warnings) });
    } catch {
      programSummaries.push({ name: program.name, supported: [], unsupported: [t.report.missing] });
    }
  }
  return {
    projectName: legacy.fileName.replace(/\.[^.]+$/, '') || legacy.fileName,
    sourceFile: legacy.fileName,
    importedAt: legacy.importedAt,
    views,
    entries,
    programs: programSummaries,
    validation: validationSections(programSummaries, validation.statistics),
    programsRaw: programs,
  };
}

function PlainTable({
  label,
  headers,
  rows,
}: {
  label: string;
  headers: string[];
  rows: string[][];
}) {
  const captionId = useId();
  return (
    <div className={styles.tableWrap} role="region" aria-labelledby={captionId} tabIndex={0}>
      <table role="grid" aria-label={label}>
        <caption id={captionId}>{label}</caption>
        <thead><tr>{headers.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${label}-${i}`}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function downloadHtml(projectName: string, html: string): void {
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${projectName.replace(/[^\w.-]+/g, '-')}-migration-report.html`;
  a.click();
  URL.revokeObjectURL(url);
}

export function MigrationReport({ projectId }: { projectId: string }) {
  const [ownOutput, setOwnOutput] = useState<OwnOutputResult[]>([]);
  const report = useQuery({
    queryKey: ['migration-report', projectId],
    queryFn: () => loadReport(projectId),
  });
  const onResults = useCallback((results: OwnOutputResult[]) => setOwnOutput(results), []);

  if (report.isPending) {
    return <div className={styles.panel}><h1>{t.report.title}</h1><p>{t.common.loading}</p></div>;
  }
  if (report.isError || report.data === undefined) {
    return (
      <div className={styles.panel}>
        <h1>{t.report.title}</h1>
        <p role="alert">{report.error instanceof Error && report.error.message === t.report.notLegacy ? t.report.notLegacy : t.report.loadError}</p>
        <Link to="/p/$project" params={{ project: projectId }}>{t.report.backToProject}</Link>
      </div>
    );
  }
  const data = report.data;
  const downloadData: MigrationReportData = {
    projectName: data.projectName,
    sourceFile: data.sourceFile,
    importedAt: data.importedAt,
    views: data.views,
    entries: data.entries,
    programs: data.programs,
    validation: data.validation,
  };
  return (
    <div>
      <h1>{t.report.title}</h1>
      <div className={styles.panel}>
        <Link to="/p/$project" params={{ project: projectId }}>{t.report.backToProject}</Link>
        <Button onPress={() => downloadHtml(data.projectName, renderReportHtml(downloadData, ownOutput))}>
          {t.report.download}
        </Button>
      </div>
      <p>{data.sourceFile} · {data.importedAt}</p>
      <section className={styles.section} aria-label={t.report.importSection}>
        <h2>{t.report.importSection}</h2>
        {data.views.map((view) => (
          <section key={view.name} aria-label={`${view.name} import`}>
            <h3>{view.name} — {view.records} {t.report.recordsSuffix}</h3>
            <PlainTable
              label={`${view.name} ${t.report.fieldsSuffix}`}
              headers={[t.report.fieldCol, t.report.legacyTypeCol, t.report.epioraTypeCol]}
              rows={view.fields.map((f) => [f.name, f.legacyType, f.type])}
            />
          </section>
        ))}
        <h3>{t.report.entriesCaption}</h3>
        <PlainTable
          label={t.report.entriesCaption}
          headers={[t.report.kindCol, t.report.itemCol, t.report.reasonCol]}
          rows={data.entries.map((e) => [e.kind, e.item, e.reason])}
        />
      </section>
      <section className={styles.section}>
        <h2>{t.report.programs}</h2>
        <PlainTable
          label={t.report.programs}
          headers={[t.report.programCol, t.report.supportedCol, t.report.unsupportedCol]}
          rows={data.programs.map((p) => [
            p.name,
            p.supported.join(', ') || t.report.none,
            p.unsupported.join(', ') || t.report.none,
          ])}
        />
      </section>
      <section className={styles.section} aria-label={t.report.validation}>
        <h2>{t.report.validation}</h2>
        {data.validation.map((section) => (
          <section key={section.command} aria-label={`${section.command} validation`}>
            <h3>{section.command}</h3>
            <div
              className={styles.tableWrap}
              role="region"
              aria-labelledby={`${section.command}-validation-caption`}
              tabIndex={0}
            >
              <table role="grid" aria-label={`${section.command} validation entries`}>
                <caption id={`${section.command}-validation-caption`}>{section.command}</caption>
                <thead><tr>
                  <th scope="col">{t.report.statisticCol}</th>
                  <th scope="col">{t.report.methodCol}</th>
                  <th scope="col">{t.report.referencesCol}</th>
                  <th scope="col">{t.report.worstErrorCol}</th>
                </tr></thead>
                <tbody>
                  {section.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td><a href={`/validation#${encodeURIComponent(entry.id)}`}>{entry.id}</a></td>
                      <td>{entry.method}</td>
                      <td>{entry.references}</td>
                      <td>{entry.worstError}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </section>
      <OwnOutput projectId={projectId} programs={data.programsRaw} onResults={onResults} />
    </div>
  );
}
