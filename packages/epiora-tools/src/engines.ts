import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../../../', import.meta.url));

function load<T = Record<string, unknown>>(rel: string): T {
  return require(`${root}${rel}`) as T;
}

export interface Engines {
  core: any;
  importer: any;
  legacy: any;
  lang: any;
  bridge: any;
  model: any;
}

let cached: Engines | undefined;
export function engines(): Engines {
  cached ??= {
    core: load('crates/epiora-wasm/pkg-node/epiora_wasm.js'),
    importer: load('crates/epiora-import-wasm/pkg-node/epiora_import_wasm.js'),
    legacy: load('crates/epiora-legacy-wasm/pkg-node/epiora_legacy_wasm.js'),
    lang: load('crates/epiora-lang-wasm/pkg-node/epiora_lang_wasm.js'),
    bridge: load('crates/epiora-bridge-wasm/pkg-node/epiora_bridge_wasm.js'),
    model: load('crates/epiora-model-wasm/pkg-node/epiora_model_wasm.js'),
  };
  return cached;
}
