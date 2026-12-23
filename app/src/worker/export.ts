// "Export to R" (v1.0 Task 17, spec §8.2): one stored run becomes
// `epiora-<procedure>-<receipt hash prefix>.zip` holding
// `analysis.R` (engine-generated verbatim corpus R), `data.csv` for
// dataset runs, and `receipt.json`. The zip is built here, inside the
// worker, with fflate — the main thread only turns the bytes into a
// download. `zipCalculator` is the calc worker's half: calculator
// exports are `analysis.R` + `receipt.json`, never a `data.csv`.

import { zipSync } from 'fflate';
import type { FreqOptions } from '@engine-types/FreqOptions';
import type { MeansOptions } from '@engine-types/MeansOptions';
import type { Receipt } from '@engine-types/Receipt';
import type { WorkingViewStamp } from '@engine-types/WorkingViewStamp';
import type { TablesOptions } from '@engine-types/TablesOptions';
import { engine, model } from './engines';
import { rpc, RpcError } from './errors';
import { replayRecipe } from './lang';
import { loadEntry } from './snapshots';
import * as datasets from '../store/repo/datasets';
import * as runs from '../store/repo/runs';
import type { Store } from '../store/types';

/** What the download code consumes: suggested name + zip bytes
 *  (`ArrayBuffer`-backed — `new Blob` requires it). */
export interface RExportZip {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** The raw `exportR`/`exportRCalc` result crossing the wasm line. */
interface WasmExport {
  script: string;
  dataCsv: Uint8Array | null;
}

const encoder = new TextEncoder();

/** `epiora-<slug>-<first 12 hex>.zip` — the §8.2 filename shape. */
export function zipRExport(
  slug: string,
  receiptSha256: string,
  wasm: WasmExport,
  receipt: Receipt,
): RExportZip {
  const files: Record<string, Uint8Array> = {
    'analysis.R': encoder.encode(wasm.script),
    'receipt.json': encoder.encode(JSON.stringify(receipt, null, 2)),
  };
  if (wasm.dataCsv !== null) {
    files['data.csv'] = wasm.dataCsv;
  }
  return {
    name: `epiora-${slug}-${receiptSha256.slice(0, 12)}.zip`,
    bytes: zipSync(files) as Uint8Array<ArrayBuffer>,
  };
}

interface ViewForExport {
  bytes: Uint8Array;
  stamp: WorkingViewStamp | null;
}

/** The exact table a stored run ran on. A plain run reads its version's
 *  snapshot; a receipt-v4 run replays the receipt's canonical recipe
 *  over its source and refuses to export when the replay no longer
 *  reproduces either stamped hash. */
export async function viewForRun(
  store: Store,
  run: runs.Run,
  receipt: Receipt,
): Promise<ViewForExport> {
  const stamp = receipt.working_view ?? null;
  if (stamp === null) {
    const entry = await loadEntry(store, run.datasetId, run.datasetVersion);
    return { bytes: entry.bytes, stamp };
  }
  const dataset = await datasets.get(store, stamp.source.id);
  if (dataset === null) {
    throw rpc('not_found', `dataset ${stamp.source.id} does not exist`);
  }
  const source = await loadEntry(store, stamp.source.id, stamp.source.version);
  const replayed = await replayRecipe(
    store,
    {
      projectId: run.projectId,
      datasetId: dataset.id,
      datasetName: dataset.name,
      source: source.bytes,
    },
    stamp.recipe_text,
  );
  if (
    replayed.recipeSha256 !== stamp.recipe_sha256 ||
    replayed.viewSha256 !== stamp.view_sha256
  ) {
    throw new RpcError(
      'EngineError',
      'recipe_replay_mismatch',
      'the stored working-view recipe does not reproduce its receipt hashes',
    );
  }
  return { bytes: replayed.view, stamp };
}

/** The export of one stored dataset run (spec §8.2, v1.1 spec §8.3). */
export async function exportRun(store: Store, runId: string): Promise<RExportZip> {
  const run = await runs.get(store, runId);
  if (run === null || run.deletedAt !== null) {
    throw rpc('not_found', `run ${runId} does not exist`);
  }
  const receipt = JSON.parse(run.receipt) as Receipt;
  const view = await viewForRun(store, run, receipt);
  if (run.procedure === 'regress' || run.procedure === 'logistic') {
    const wasm = (await model()).exportR(
      view.bytes,
      run.datasetId,
      run.datasetVersion,
      JSON.stringify(view.stamp),
      run.procedure,
      run.options,
      run.receiptHash,
    ) as WasmExport;
    return zipRExport(run.procedure, run.receiptHash, wasm, receipt);
  }
  const eng = await engine();
  const options = JSON.parse(run.options) as
    | FreqOptions
    | TablesOptions
    | MeansOptions;
  const wasm = eng.exportR(
    run.datasetId,
    run.datasetVersion,
    view.bytes,
    view.stamp,
    run.procedure,
    options,
    run.receiptHash,
  ) as WasmExport;
  return zipRExport(run.procedure, run.receiptHash, wasm, receipt);
}
