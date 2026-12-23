import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../../../', import.meta.url));

function load<T = Record<string, unknown>>(crate: string, moduleFile: string): T {
  const packaged = fileURLToPath(new URL(`../wasm/${crate}/${moduleFile}`, import.meta.url));
  if (existsSync(packaged)) return require(packaged) as T;
  return require(`${root}crates/${crate}/pkg-node/${moduleFile}`) as T;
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
    core: load('epiora-wasm', 'epiora_wasm.js'),
    importer: load('epiora-import-wasm', 'epiora_import_wasm.js'),
    legacy: load('epiora-legacy-wasm', 'epiora_legacy_wasm.js'),
    lang: load('epiora-lang-wasm', 'epiora_lang_wasm.js'),
    bridge: load('epiora-bridge-wasm', 'epiora_bridge_wasm.js'),
    model: load('epiora-model-wasm', 'epiora_model_wasm.js'),
  };
  return cached;
}
