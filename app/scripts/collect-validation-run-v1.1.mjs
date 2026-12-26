// app/scripts/collect-validation-run-v1.1.mjs — GitHub collection for
// the v1.1 validation report. This is the only v1.1 network-facing
// code: it reads the fixed source runs' artifacts and job logs and
// returns the pure renderer's input. Missing artifacts or log lines
// become empty inputs; the renderer reports them as "not reported by
// run <id>" rather than treating an incomplete source run as a pass.

import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ghJson, ghText, ghUnzip } from './collect-validation-run.mjs';

const runIdFromUrl = (url) => {
  const m = /github\.com\/([^/]+)\/([^/]+)\/actions\/runs\/(\d+)/.exec(url ?? '');
  if (m === null) throw new Error(`not a GitHub Actions run URL: ${url}`);
  return m;
};

const readIfExists = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

const filesRecursive = function* (dir) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, ent.name);
    if (ent.isDirectory()) yield* filesRecursive(path);
    else if (ent.isFile()) yield path;
  }
};


/** Collects the v1.1 input. `overrides` keys are `engine`, `import`,
 *  `rExport`, `desktop` and `legacy`, each a run URL; absent keys use
 *  the newest same-commit sibling of that workflow name. */
export function collectV11(runUrl, overrides = {}) {
  const m = runIdFromUrl(runUrl);
  const [, owner, repo, runId] = m;
  const api = (p) => `repos/${owner}/${repo}/${p}`;
  const run = ghJson(api(`actions/runs/${runId}`));
  const sha = run.head_sha;
  const attempt = run.run_attempt;
  const tmp = mkdtempSync(join(tmpdir(), 'epiora-validation-v11-'));
  try {
    const jobLog = (j) => (j === undefined ? '' : ghText(api(`actions/jobs/${j.id}/logs`)));
    const jobsOf = (meta) => ghJson(api(`actions/runs/${meta.id}/jobs?per_page=100`)).jobs;
    const artifactsOf = (meta) => ghJson(api(`actions/runs/${meta.id}/artifacts?per_page=100`)).artifacts;

    // Latest attempt's perf artifact. It is optional by design: a
    // failed perf job can upload only a partial summary, and the report
    // must say exactly what was not reported.
    const appArts = artifactsOf(run);
    const perf = appArts
      .filter((a) => a.name === 'perf-results')
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
    if (perf !== undefined) ghUnzip(api(`actions/artifacts/${perf.id}/zip`), join(tmp, 'perf'));

    const appJobs = ghJson(api(`actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`)).jobs;
    const appJob = appJobs.find((j) => j.name === 'app');
    const earlierAttempts = [];
    for (let n = 1; n < attempt; n++) {
      const js = ghJson(api(`actions/runs/${runId}/attempts/${n}/jobs?per_page=100`)).jobs;
      const p = js.find((j) => j.name === 'perf');
      earlierAttempts.push({ attempt: n, conclusion: p?.conclusion ?? 'not run', perfJobLog: jobLog(p) });
    }

    const siblings = ghJson(api(`actions/runs?head_sha=${sha}&per_page=100`)).workflow_runs;
    const sibling = (name) =>
      siblings.find((r) => r.name === name && r.conclusion === 'success') ??
      siblings.find((r) => r.name === name);
    const overrideRun = (url) => {
      if (!url) return undefined;
      const om = runIdFromUrl(url);
      return ghJson(`repos/${om[1]}/${om[2]}/actions/runs/${om[3]}`);
    };
    const pick = (key, name) => {
      const meta = overrideRun(overrides[key]) ?? sibling(name);
      if (meta === undefined) throw new Error(`no ${name} run for ${sha}`);
      return meta;
    };
    const engineMeta = pick('engine', 'engine');
    const importMeta = pick('import', 'import');
    const rExportMeta = pick('rExport', 'r-export');
    const desktopMeta = pick('desktop', 'desktop');
    const legacyMeta = pick('legacy', 'legacy');

    // Engine validation artifacts are optional: an in-progress or red
    // source run still produces a truthful report with missing fields.
    const engineArts = artifactsOf(engineMeta);
    const art = (name) => engineArts.find((a) => a.name === name);
    let validationMd = '';
    let validationJson = { engine_version: 'unknown', commit: sha, run_url: engineMeta.html_url, statistics: [] };
    if (art('v0.2-validation-md') !== undefined) {
      ghUnzip(api(`actions/artifacts/${art('v0.2-validation-md').id}/zip`), join(tmp, 'eng-md'));
      validationMd = readdirSync(join(tmp, 'eng-md'))
        .map((f) => readFileSync(join(tmp, 'eng-md', f), 'utf8'))
        .find((t) => t.startsWith('# Epiora')) ?? '';
    }
    if (art('v1.0-validation-json') !== undefined) {
      ghUnzip(api(`actions/artifacts/${art('v1.0-validation-json').id}/zip`), join(tmp, 'eng-json'));
      validationJson = JSON.parse(readFileSync(join(tmp, 'eng-json', 'validation.json'), 'utf8'));
    }
    const parity = {};
    if (art('corpus-parity-lines') !== undefined) {
      ghUnzip(api(`actions/artifacts/${art('corpus-parity-lines').id}/zip`), join(tmp, 'parity'));
      for (const path of filesRecursive(join(tmp, 'parity'))) {
        parity[path.split(/[\\/]/).pop()] = readFileSync(path, 'utf8');
      }
    }
    const engineJob = jobsOf(engineMeta).find((j) => j.name === 'engine');

    const importJob = jobsOf(importMeta).find((j) => j.name === 'import') ?? jobsOf(importMeta)[0];
    const rExportJob = jobsOf(rExportMeta).find((j) => j.name === 'r-export') ?? jobsOf(rExportMeta)[0];
    const desktopJobs = jobsOf(desktopMeta);
    const linuxJob = desktopJobs.find((j) => j.name.includes('ubuntu'));
    const legacyJobs = jobsOf(legacyMeta);
    const mdbJob = legacyJobs.find((j) => j.name === 'mdb-wasm');
    const sqlJob = legacyJobs.find((j) => j.name === 'sqlserver');

    const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
    const generatedByUrl = GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_RUN_ID
      ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
      : null;

    return {
      source: {
        url: run.html_url,
        id: run.id,
        attempt,
        sha,
        event: run.event,
        conclusion: run.conclusion,
        workflow: run.name,
      },
      generatedByUrl,
      gatesMd: readIfExists(join(tmp, 'perf', 'gates.md')),
      summaryMd: readIfExists(join(tmp, 'perf', 'summary.md')),
      appJobLog: jobLog(appJob),
      earlierAttempts,
      importRun: {
        id: importMeta.id,
        url: importMeta.html_url,
        sha: importMeta.head_sha,
        conclusion: importMeta.conclusion,
        jobLog: jobLog(importJob),
      },
      engineRun: {
        id: engineMeta.id,
        url: engineMeta.html_url,
        sha: engineMeta.head_sha,
        conclusion: engineMeta.conclusion,
        jobConclusion: engineJob?.conclusion ?? null,
        validationMd,
        validationJson,
        jobLog: jobLog(engineJob),
        parity,
      },
      rExportRun: {
        id: rExportMeta.id,
        url: rExportMeta.html_url,
        sha: rExportMeta.head_sha,
        conclusion: rExportMeta.conclusion,
        jobConclusion: rExportJob?.conclusion ?? null,
        jobLog: jobLog(rExportJob),
      },
      desktopRun: {
        id: desktopMeta.id,
        url: desktopMeta.html_url,
        sha: desktopMeta.head_sha,
        conclusion: desktopMeta.conclusion,
        linuxBundleConclusion: linuxJob?.conclusion ?? null,
        artifacts: artifactsOf(desktopMeta).map((a) => ({ name: a.name, size_in_bytes: a.size_in_bytes })),
        linuxBundleJobLog: jobLog(linuxJob),
      },
      legacyRun: {
        id: legacyMeta.id,
        url: legacyMeta.html_url,
        sha: legacyMeta.head_sha,
        conclusion: legacyMeta.conclusion,
        mdbConclusion: mdbJob?.conclusion ?? null,
        sqlserverConclusion: sqlJob?.conclusion ?? null,
        mdbJobLog: jobLog(mdbJob),
        sqlserverJobLog: jobLog(sqlJob),
      },
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
