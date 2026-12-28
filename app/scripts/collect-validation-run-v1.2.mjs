// app/scripts/collect-validation-run-v1.2.mjs — GitHub collection for
// the v1.2 validation report. It reuses the v1.1 collector for the
// unchanged evidence runs, then adds the owner-named tools and bridge
// runs, the Task 7 decision table and the validation job's captured
// EI7 comparison output. Missing artifacts or log lines become empty
// inputs; the renderer reports them rather than treating them as passes.

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ghJson, ghText } from './collect-validation-run.mjs';
import { collectV11 } from './collect-validation-run-v1.1.mjs';

const runParts = (url) => {
  const m = /github\.com\/([^/]+)\/([^/]+)\/actions\/runs\/(\d+)/.exec(url ?? '');
  if (m === null) throw new Error(`not a GitHub Actions run URL: ${url}`);
  return m;
};

const osOf = (name) => {
  if (name.includes('ubuntu')) return 'ubuntu-24.04';
  if (name.includes('windows')) return 'windows-latest';
  if (name.includes('macos')) return 'macos-latest';
  return /\(([^,)]+)/.exec(name)?.[1] ?? name;
};

const readIfExists = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

function collectRunWithJobs(runUrl, pickJobs) {
  const [, owner, repo, runId] = runParts(runUrl);
  const api = (p) => `repos/${owner}/${repo}/${p}`;
  const meta = ghJson(api(`actions/runs/${runId}`));
  const jobs = ghJson(api(`actions/runs/${runId}/jobs?per_page=100`)).jobs;
  const jobLog = (j) => (j === undefined ? '' : ghText(api(`actions/jobs/${j.id}/logs`)));
  return { meta, jobs: pickJobs(jobs, jobLog) };
}

/** Collects the v1.2 renderer input. Every run URL is explicit because
 *  path-filtered sibling workflows intentionally sit at different commits. */
export function collectV12(runUrl, overrides = {}, env = process.env) {
  const base = collectV11(runUrl, overrides);
  if (!overrides.tools || !overrides.bridge) {
    throw new Error('v1.2 collection requires explicit tools and bridge validation run URLs');
  }

  const tools = collectRunWithJobs(overrides.tools, (jobs, jobLog) => {
    const testJobs = jobs
      .filter((j) => j.name.startsWith('test ('))
      .map((j) => ({ os: osOf(j.name), name: j.name, conclusion: j.conclusion, log: jobLog(j) }));
    const smokeJobs = jobs
      .filter((j) => j.name.startsWith('npx_smoke ('))
      .map((j) => ({ os: osOf(j.name), name: j.name, conclusion: j.conclusion, log: jobLog(j) }));
    return { testJobs, smokeJobs };
  });

  const bridge = collectRunWithJobs(overrides.bridge, (jobs, jobLog) => {
    const test = jobs.find((j) => j.name === 'test');
    const live = jobs.find((j) => j.name === 'live-smoke');
    return {
      test,
      live,
      testJobLog: jobLog(test),
      liveSmokeJobLog: jobLog(live),
    };
  });

  const root = fileURLToPath(new URL('../../', import.meta.url));
  const ei7File = env.EI7_REGRESSION_COMPARISON_FILE ?? 'target/ei7-regression-comparison.txt';
  return {
    ...base,
    toolsRun: {
      id: tools.meta.id,
      url: tools.meta.html_url,
      sha: tools.meta.head_sha,
      conclusion: tools.meta.conclusion,
      testJobs: tools.jobs.testJobs,
      smokeJobs: tools.jobs.smokeJobs,
    },
    bridgeRun: {
      id: bridge.meta.id,
      url: bridge.meta.html_url,
      sha: bridge.meta.head_sha,
      conclusion: bridge.meta.conclusion,
      testConclusion: bridge.jobs.test?.conclusion ?? null,
      testJobLog: bridge.jobs.testJobLog,
      liveSmokeConclusion: bridge.jobs.live?.conclusion ?? null,
      liveSmokeJobLog: bridge.jobs.liveSmokeJobLog,
      liveSmokeSteps: bridge.jobs.live?.steps ?? [],
    },
    ei7RegressionLog: readIfExists(ei7File),
    decisionsMd: readFileSync(`${root}docs/decisions.md`, 'utf8'),
  };
}
