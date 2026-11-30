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

function families(run: RunRecord): Record<string, unknown> {
  const result = asObject(run.result) ?? {};
  if (run.procedure === 'freq') {
    const tables = Array.isArray(result.tables) ? result.tables : [];
    return { freq: tables[0] };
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

function compareOutputs(outputs: Ei7Result[], runs: RunRecord[], fileName: string): OwnOutputResult {
  const runByCommand = new Map<string, RunRecord>();
  for (const run of runs) {
    const firstLine = run.command.split('\n')[0] ?? '';
    runByCommand.set(normCommand(firstLine), run);
  }
  const rows: ComparisonRow[] = [];
  let compared = 0;
  for (const output of outputs) {
    const run = runByCommand.get(normCommand(output.command));
    if (run === undefined) continue;
    const actualByFamily = families(run);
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
        status: actual === null ? 'Not matched' : equal ? 'Equal' : 'Different',
      });
    }
  }
  return { fileName, rows, compared };
}

async function runMatchingPrograms(
  projectId: string,
  programs: Program[],
  outputs: Ei7Result[][],
): Promise<RunRecord[]> {
  const commands = new Set(outputs.flat().map((o) => normCommand(o.command)));
  const matching = programs.filter((program) => {
    const lines = program.text.split(/\r?\n/).map(normCommand);
    return [...commands].some((command) => lines.includes(command));
  });
  if (matching.length === 0) return [];
  const datasets = await dataApi.listDatasets(projectId);
  const start = datasets.find((d) => d.name.toLowerCase() === 'oswego' && d.currentVersion > 0) ??
    datasets.find((d) => d.currentVersion > 0);
  if (start === undefined) return [];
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
  return runs;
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
    setNoMatch(false);
    try {
      const parsed: { name: string; outputs: Ei7Result[] }[] = [];
      for (const file of Array.from(files)) {
        parsed.push({ name: file.name, outputs: parseEi7Html(await file.text(), labels) });
      }
      const runs = await runMatchingPrograms(projectId, programs, parsed.map((p) => p.outputs));
      if (runs.length === 0) {
        setNoMatch(true);
        finish([]);
        return;
      }
      finish(parsed.map((p) => compareOutputs(p.outputs, runs, p.name)));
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
      {noMatch && <p>{t.report.noMatchingPrograms}</p>}
      {results.map((result) => (
        <section key={result.fileName} aria-label={result.fileName}>
          <h3>{result.fileName}</h3>
          <p>{result.compared} {t.report.comparedSuffix}</p>
          <table role="grid" aria-label={`${result.fileName} comparison`}>
            <caption>{result.fileName}</caption>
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
                  <td>{row.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </section>
  );
}
