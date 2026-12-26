// `logistic_large` (v1.2 plan Task 18): the first-use LOGISTIC path on
// a deterministic synthetic cohort — cold analysis-session open
// (snapshot load, lang-wasm replay) plus the program-planner
// REGRESS/LOGISTIC path (lazy model-wasm load, IRLS fit, run insert).
// `ms` is the sum; `open_ms` and `model_ms` are recorded separately.
// CSV import is fixture setup, not part of `ms`. v1.2 Task 19 gates
// the median at the owner-picked 2,932 ms (PR #163 option B).
//
// The cohort is 250,000 rows: one quarter of the established
// 1,000,000-row perf dataset. LOGISTIC pays several full design-matrix
// passes per IRLS iteration, so the quarter size keeps a 10-sample
// browser dispatch bounded while remaining far larger than the Epi
// Info reference data (609 rows in EvansCounty7). Rows come from a
// seeded xorshift32 generator (seed 20261205), never Math.random; the
// seed and row count are part of the generated file name.

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  importCsv,
  runScenario,
  scenarioEnabled,
  skipScenario,
} from './shared';
import type { SampleCtx } from './shared';
import type { ProgramEvent } from '../../src/worker/lang';

const LOGISTIC_ROWS = 250_000;
const LOGISTIC_SEED = 20261205;
const WORK = fileURLToPath(new URL('../../../target/perf', import.meta.url));
const LOGISTIC_CSV = resolve(
  WORK,
  `logistic-${LOGISTIC_ROWS}-seed${LOGISTIC_SEED}.csv`,
);
const COMMAND = 'LOGISTIC outcome = exposure age measure1 (grp)\n';
const GROUPS = ['alpha', 'beta', 'gamma'] as const;

/** xorshift32 → unsigned int; s must stay non-zero. Same generator
 *  shape as perf/gen-csv.mjs, with this scenario's own pinned seed. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return s >>> 0;
  };
}

/** Writes the deterministic cohort atomically. The outcome is drawn
 *  from a moderate logistic signal in exposure, age, measure1 and grp
 *  so the fit converges without separation; the statistical values are
 *  not fixtures and are never asserted. */
function writeLogisticCsv(path: string): void {
  const tmp = `${path}.tmp`;
  const rng = makeRng(LOGISTIC_SEED);
  const u = () => rng() / 0x1_0000_0000;
  writeFileSync(tmp, 'id,outcome,exposure,age,measure1,grp\n');
  let pending = '';
  for (let id = 1; id <= LOGISTIC_ROWS; id++) {
    const exposure = rng() & 1;
    const age = 18 + Math.floor(u() * 70);
    const measure1 = 250 + u() * 500;
    const grp = GROUPS[Math.floor(u() * GROUPS.length)] ?? 'alpha';
    const groupEffect = grp === 'beta' ? 0.1 : grp === 'gamma' ? 0.35 : -0.2;
    const eta =
      -0.75 +
      exposure * 0.7 +
      0.025 * (age - 50) +
      0.002 * (measure1 - 500) +
      groupEffect;
    const probability = 1 / (1 + Math.exp(-eta));
    const outcome = u() < probability ? 1 : 0;
    pending +=
      `${id},${outcome},${exposure},${age},${measure1.toFixed(4)},${grp}\n`;
    if (id % 8192 === 0) {
      appendFileSync(tmp, pending);
      pending = '';
    }
  }
  if (pending !== '') appendFileSync(tmp, pending);
  renameSync(tmp, path);
}

function ensureLogisticCsv(): void {
  if (existsSync(LOGISTIC_CSV)) return;
  mkdirSync(dirname(LOGISTIC_CSV), { recursive: true });
  writeLogisticCsv(LOGISTIC_CSV);
}

export async function runLogistic(ctx: SampleCtx): Promise<void> {
  const name = 'logistic_large';
  if (ctx.gatedOnly || !scenarioEnabled(name)) return;
  if (ctx.projectId === '') {
    skipScenario(ctx, name, 'create_project failed');
    return;
  }
  ensureLogisticCsv();
  await ctx.page.route('**/perf-csv/logistic', (route) =>
    route.fulfill({ path: LOGISTIC_CSV }),
  );
  await runScenario(ctx, name, async () => {
    // A dedicated project keeps the unfiltered run's 1M CSV and legacy
    // views out of openSession's linked-snapshot preload; filtered and
    // unfiltered invocations measure the same logistic working view.
    const projectId = await ctx.page.evaluate(
      async () => (await window.dataApi.createProject('Perf logistic')).id,
    );
    const imported = await importCsv(ctx.page, '/perf-csv/logistic', {
      projectId,
      datasetName: 'logistic-large.csv',
    });
    const result = await ctx.page.evaluate(
      async ({ projectId, datasetId, command }) => {
        const api = window.dataApi;
        const events: ProgramEvent[] = [];
        const { currentVersion } = await api.getDataset(datasetId);
        const t0 = performance.now();
        const session = await api.openSession(projectId, datasetId, currentVersion);
        const tOpen = performance.now();
        await api.runProgram(session.sessionId, command, (event) => {
          events.push(event);
        });
        const tModel = performance.now();
        const run = events.find(
          (event) => event.kind === 'run' && event.run?.procedure === 'logistic',
        )?.run;
        if (run === undefined) {
          throw new Error('LOGISTIC produced no run event');
        }
        const modelResult = run.result as {
          iterations?: unknown;
          n_used?: unknown;
        };
        if (
          typeof modelResult.iterations !== 'number' ||
          typeof modelResult.n_used !== 'number'
        ) {
          throw new Error('LOGISTIC iterations or cases included is undefined');
        }
        return {
          ms: tModel - t0,
          open_ms: tOpen - t0,
          model_ms: tModel - tOpen,
          iterations: modelResult.iterations,
          n_used: modelResult.n_used,
        };
      },
      { projectId, datasetId: imported.datasetId, command: COMMAND },
    );
    return {
      rows: LOGISTIC_ROWS,
      ...result,
    };
  });
}
