// Optional "your own output" comparison (v1.1 spec §6.2): parse Epi
// Info 7 HTML in the app, re-run matching saved programs in the data
// worker, and compare mapped numbers at `ei7_display` precision.

import { useState } from 'react';
import { Button, FileTrigger } from '../../ui/components';
import { dataApi } from '../../worker/client';
import type { Program, RunRecord } from '../../worker/api';
import { t } from '../../ui/strings';
import labelsJson from '../../../../fixtures/ei7/labels.json';
import { parseEi7Html, type Ei7Result, type Labels } from './ei7-parse';
import type { ComparisonRow, OwnOutputResult } from './report-html';
import styles from '../legacy.module.css';

const labels = labelsJson as Labels;
const QNORM_0_975 = 1.959963984540054;
const EI7_Z = 1.96;

type JsonObject = Record<string, unknown>;

function normCommand(command: string): string {
  return command.toUpperCase().replace(/\s+/g, ' ').replace(/\s*=\s*/g, '=').trim();
}

function asObject(value: unknown): JsonObject | null {
  return typeof value === 'object' && value !== null ? value as JsonObject : null;
}

function resolvePath(actual: unknown, path: string): unknown {
  let node = actual;
  for (const seg of path.split('.')) {
    const m = /^(.*)\[(\d+)\]$/.exec(seg);
    const obj = asObject(node);
    if (obj === null) return undefined;
    if (m !== null) {
      const array = obj[m[1] ?? ''];
      node = Array.isArray(array) ? array[Number(m[2])] : undefined;
    } else {
      node = obj[seg];
    }
  }
  return node;
}

function isZBased(key: string): boolean {
  return (key.endsWith('.lower') || key.endsWith('.upper')) &&
    (key.includes('ci_95_wald.') || (key.includes('mantel_haenszel.') && key.includes('.ci_95.')));
}

function isPercent(key: string): boolean {
  return key.includes('risk.difference');
}

function siblingBound(path: string): string {
  if (path.endsWith('.lower')) return `${path.slice(0, -'.lower'.length)}.upper`;
  if (path.endsWith('.upper')) return `${path.slice(0, -'.upper'.length)}.lower`;
  return path;
}

function rescaleZ(key: string, lo: number, hi: number, lower: boolean): number {
  const sign = lower ? -EI7_Z : EI7_Z;
  if (key.includes('odds_ratio') || key.includes('risk_ratio')) {
    const center = Math.sqrt(lo * hi);
    const se = (Math.log(hi) - Math.log(lo)) / (2 * QNORM_0_975);
    return center * Math.exp(sign * se);
  }
  const center = (lo + hi) / 2;
  const se = (hi - lo) / (2 * QNORM_0_975);
  return center + sign * se;
}

function finiteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** The owner-documented EI7 FREQ display mapping used by the corpus
 *  comparator: missing first, cumulative percentages in display order
 *  and Total as the category sum rather than the engine's in-scope
 *  record count (docs/decisions.md, Task 14 choice 2). */
function freqDisplayTable(table: unknown): unknown {
  const source = asObject(table);
  if (source === null) return table;
  const labels = Array.isArray(source.labels) ? source.labels : [];
  const categories: JsonObject[] = Array.isArray(source.categories)
    ? source.categories.map((category) => ({ ...(asObject(category) ?? {}) }))
    : [];
  const order = categories.map((_, index) => index);
  const missingIndex = labels.findIndex((label) => label === '(missing)');
  if (missingIndex >= 0 && missingIndex < categories.length) {
    order.splice(0, order.length, missingIndex, ...order.filter((index) => index !== missingIndex));
  }
  let cumulative = 0;
  const mappedCategories: JsonObject[] = order.map((index) => {
    const category = categories[index] ?? {};
    cumulative += finiteNumber(category.percent);
    return { ...category, cumulative_percent: cumulative };
  });
  const total = mappedCategories.reduce((sum, category) => sum + finiteNumber(category.count), 0);
  return {
    ...source,
    labels: order.map((index) => labels[index]).filter((label) => label !== undefined),
    categories: mappedCategories,
    total,
  };
}

function families(run: RunRecord): Record<string, unknown> {
  const result = asObject(run.result) ?? {};
  if (run.procedure === 'freq') {
    const tables = Array.isArray(result.tables) ? result.tables : [];
    return { freq: freqDisplayTable(tables[0]) };
  }
  if (run.procedure === 'means') return { means: result };
  const two = asObject(result.two_by_two);
  if (two !== null) {
    const stratified = asObject(two.stratified);
    return {
      two_by_two: two.crude,
      stratified_two_by_two: asObject(stratified?.stats)?.stats ?? asObject(stratified)?.stats,
    };
  }
  const rxc = asObject(result.rx_c);
  return rxc === null ? {} : { rxc: rxc.stats };
}

function actualValue(key: string, actualByFamily: Record<string, unknown>): number | null {
  const dot = key.indexOf('.');
  if (dot < 0) return null;
  const family = key.slice(0, dot);
  const path = key.slice(dot + 1);
  const familyActual = actualByFamily[family];
  const node = resolvePath(familyActual, path);
  if (typeof node !== 'number' || !Number.isFinite(node)) return null;
  let compared = node;
  if (isZBased(key)) {
    const sibling = resolvePath(familyActual, siblingBound(path));
    if (typeof sibling !== 'number' || !Number.isFinite(sibling)) return null;
    const lower = path.endsWith('.lower');
    const lo = lower ? node : sibling;
    const hi = lower ? sibling : node;
    compared = rescaleZ(key, lo, hi, lower);
  }
  return isPercent(key) ? compared * 100 : compared;
}

function displayTol(decimals: number): number {
  let tol = 0.5;
  for (let i = 0; i < decimals; i++) tol /= 10;
  return tol;
}

/** Occurrence-aware section/run pairing. The n-th output section for
 *  a command pairs only with the n-th run of that command; ambiguous
 *  or count-mismatched commands return null for every section. */
export function matchOutputRuns(
  outputs: Ei7Result[],
  runs: RunRecord[],
  sharedCommands: Set<string> = new Set(),
): (RunRecord | null)[] {
  const outputCounts = new Map<string, number>();
  for (const output of outputs) {
    const command = normCommand(output.command);
    outputCounts.set(command, (outputCounts.get(command) ?? 0) + 1);
  }
  const runsByCommand = new Map<string, RunRecord[]>();
  for (const run of runs) {
    const firstLine = run.command.split('\n')[0] ?? '';
    const command = normCommand(firstLine);
    const list = runsByCommand.get(command) ?? [];
    list.push(run);
    runsByCommand.set(command, list);
  }
  const occurrences = new Map<string, number>();
  return outputs.map((output) => {
    const command = normCommand(output.command);
    const occurrence = occurrences.get(command) ?? 0;
    occurrences.set(command, occurrence + 1);
    const commandRuns = runsByCommand.get(command) ?? [];
    if (sharedCommands.has(command) || commandRuns.length !== (outputCounts.get(command) ?? 0)) {
      return null;
    }
    return commandRuns[occurrence] ?? null;
  });
}

export function compareOutputs(
  outputs: Ei7Result[],
  runs: RunRecord[],
  fileName: string,
  sharedCommands: Set<string> = new Set(),
): OwnOutputResult {
  const matchedRuns = matchOutputRuns(outputs, runs, sharedCommands);
  const rows: ComparisonRow[] = [];
  let compared = 0;
  outputs.forEach((output, index) => {
    const run = matchedRuns[index];
    const actualByFamily = run === null || run === undefined ? {} : families(run);
    for (const value of output.values) {
      if (value.key === null) continue;
      compared += 1;
      const actual = actualValue(value.key, actualByFamily);
      const equal = actual !== null && Math.abs(actual - value.value) <= displayTol(value.decimals);
      rows.push({
        command: output.command,
        label: value.label,
        ei7Text: value.text,
        epioraText: actual === null ? t.report.none : String(actual),
        status: actual === null ? 'missing' : equal ? 'equal' : 'different',
      });
    }
  });
  return { fileName, rows, compared };
}

function sharedProgramCommands(programs: Program[]): Set<string> {
  const programsByCommand = new Map<string, Set<string>>();
  for (const program of programs) {
    const lines = new Set(program.text.split(/\r?\n/).map(normCommand).filter((line) => line !== ''));
    for (const line of lines) {
      const owners = programsByCommand.get(line) ?? new Set<string>();
      owners.add(program.id);
      programsByCommand.set(line, owners);
    }
  }
  return new Set(
    [...programsByCommand]
      .filter(([, owners]) => owners.size > 1)
      .map(([command]) => command),
  );
}

interface MatchingProgramRuns {
  runs: RunRecord[];
  sharedCommands: Set<string>;
}

async function runMatchingPrograms(
  projectId: string,
  programs: Program[],
  outputs: Ei7Result[][],
): Promise<MatchingProgramRuns> {
  const commands = new Set(outputs.flat().map((o) => normCommand(o.command)));
  const matching = programs.filter((program) => {
    const lines = program.text.split(/\r?\n/).map(normCommand);
    return [...commands].some((command) => lines.includes(command));
  });
  if (matching.length === 0) return { runs: [], sharedCommands: new Set() };
  const datasets = await dataApi.listDatasets(projectId);
  const start = datasets.find((d) => d.name.toLowerCase() === 'oswego' && d.currentVersion > 0) ??
    datasets.find((d) => d.currentVersion > 0);
  if (start === undefined) return { runs: [], sharedCommands: new Set() };
  const runs: RunRecord[] = [];
  for (const program of matching) {
    try {
      const session = await dataApi.openSession(projectId, start.id, start.currentVersion);
      const result = await dataApi.runProgram(session.sessionId, program.text, () => {});
      for (const event of result.events) {
        if (event.kind === 'run' && event.run !== undefined) runs.push(event.run);
      }
    } catch {
      // A saved program can reference a raw Epi Info path or a view that did
      // not import. It does not prevent comparing the programs that do run.
    }
  }
  return { runs, sharedCommands: sharedProgramCommands(matching) };
}

export function OwnOutput({
  projectId,
  programs,
  onResults,
}: {
  projectId: string;
  programs: Program[];
  onResults: (results: OwnOutputResult[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileErrors, setFileErrors] = useState<{ fileName: string; message: string }[]>([]);
  const [results, setResults] = useState<OwnOutputResult[]>([]);
  const [noMatch, setNoMatch] = useState(false);

  const finish = (next: OwnOutputResult[]) => {
    setResults(next);
    onResults(next);
  };

  const compare = async (files: FileList | null) => {
    if (files === null || files.length === 0) return;
    setBusy(true);
    setError(null);
    setFileErrors([]);
    setNoMatch(false);
    try {
      const parsed: { name: string; outputs: Ei7Result[] }[] = [];
      const parseErrors: { fileName: string; message: string }[] = [];
      for (const file of Array.from(files)) {
        try {
          parsed.push({ name: file.name, outputs: parseEi7Html(await file.text(), labels) });
        } catch (e) {
          parseErrors.push({
            fileName: file.name,
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
      setFileErrors(parseErrors);
      if (parsed.length === 0) {
        finish([]);
        return;
      }
      const matched = await runMatchingPrograms(projectId, programs, parsed.map((p) => p.outputs));
      if (matched.runs.length === 0) {
        setNoMatch(true);
        finish([]);
        return;
      }
      finish(parsed.map((p) => compareOutputs(p.outputs, matched.runs, p.name, matched.sharedCommands)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={t.report.ownOutput}>
      <h2>{t.report.ownOutput}</h2>
      <p>{t.report.ownOutputIntro}</p>
      <FileTrigger allowsMultiple onSelect={(files) => void compare(files)}>
        <Button isDisabled={busy}>{t.report.chooseOutputs}</Button>
      </FileTrigger>
      {busy && <p role="status">{t.report.comparing}</p>}
      {error !== null && <p role="alert">{error}</p>}
      {fileErrors.map((fileError, index) => (
        <p role="alert" key={`${fileError.fileName}:${index}`}>{fileError.fileName}: {fileError.message}</p>
      ))}
      {noMatch && <p>{t.report.noMatchingPrograms}</p>}
      {results.map((result, resultIndex) => (
        <section key={result.fileName} aria-label={result.fileName}>
          <h3>{result.fileName}</h3>
          <p>{result.compared} {t.report.comparedSuffix}</p>
          <div
            className={styles.tableWrap}
            role="region"
            aria-labelledby={`own-output-comparison-${resultIndex}`}
            tabIndex={0}
          >
            <table role="grid" aria-label={`${result.fileName} comparison`}>
              <caption id={`own-output-comparison-${resultIndex}`}>{result.fileName} comparison</caption>
              <thead>
                <tr>
                  <th scope="col">{t.report.commandCol}</th>
                  <th scope="col">{t.report.labelCol}</th>
                  <th scope="col">{t.report.ei7ValueCol}</th>
                  <th scope="col">{t.report.epioraValueCol}</th>
                  <th scope="col">{t.report.statusCol}</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, index) => (
                  <tr key={`${row.command}:${row.label}:${index}`}>
                    <td>{row.command}</td>
                    <td>{row.label}</td>
                    <td>{row.ei7Text}</td>
                    <td>{row.epioraText}</td>
                    <td>{t.report[row.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </section>
  );
}
