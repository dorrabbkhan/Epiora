// `legacy_import_large` (v1.1 plan Task 18): the complete legacy
// import pipeline for the synthetic Epi Info 7 Access project built by
// scripts/bench/legacy-large.mjs. `ms` is inspectLegacy + commitLegacy;
// the two phases are also recorded separately so the report can show
// where the time goes. Gated at 5,343 ms median (owner re-pick
// 2026-12-02, PR #134; Task 19's 3,255 ms superseded); the D7
// throttled pass stays report-only.

import {
  ensureLegacyMdb,
  LEGACY_ROWS,
  runScenario,
  scen,
  scenarioEnabled,
} from './shared';
import type { SampleCtx } from './shared';

export async function runLegacy(ctx: SampleCtx): Promise<void> {
  const name = 'legacy_import_large';
  if (ctx.gatedOnly || !scenarioEnabled(name)) return;
  ensureLegacyMdb();
  await runScenario(ctx, scen(name), async () => {
    const result = await ctx.page.evaluate(async () => {
      const api = window.dataApi;
      const w = window as unknown as { __perfProgress?: string };
      w.__perfProgress = '';
      const bytes = await (await fetch('/perf-legacy/large.mdb')).arrayBuffer();
      const file = new File([bytes], 'legacy-large.mdb');
      const t0 = performance.now();
      const preview = await api.inspectLegacy([file]);
      const tInspect = performance.now();
      await api.beginLegacyImport(preview.previewId);
      await api.commitLegacy(preview.previewId, (p) => {
        w.__perfProgress = `${p.stage} ${p.done}/${p.total}`;
      });
      const tCommit = performance.now();
      return {
        ms: tCommit - t0,
        inspect_ms: tInspect - t0,
        commit_ms: tCommit - tInspect,
        views: preview.project.views.length,
      };
    });
    return {
      ms: result.ms,
      inspect_ms: result.inspect_ms,
      commit_ms: result.commit_ms,
      rows: LEGACY_ROWS,
      views: result.views,
    };
  });
}
