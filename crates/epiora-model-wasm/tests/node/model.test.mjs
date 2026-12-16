// Real-wasm parity replay (v1.2 plan Task 6). The native
// `model_wasm_matches_native_bit_for_bit` test writes
// `target/parity/epiora-model-wasm-cases.jsonl`; this test feeds every
// input through the nodejs `pkg-parity` build and requires the same
// `{input,ok|err}` line byte-for-byte — there is no tolerance.

import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const wasm = require("../../pkg-parity/epiora_model_wasm.js");

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..", "..");
const casesPath = join(root, "target/parity/epiora-model-wasm-cases.jsonl");
const wasmPath = join(root, "target/parity/epiora-model-wasm-wasm.jsonl");

function hexDecode(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  }
  return out;
}

function parityLine(input, result) {
  let line = `{"input":${JSON.stringify(input)}`;
  if (result.ok !== undefined) {
    line += `,"ok":${JSON.stringify(result.ok)}`;
  } else {
    line += `,"err":{"code":${JSON.stringify(result.err.code)},"message":${JSON.stringify(result.err.message)}}`;
  }
  return `${line}}`;
}

test("model_wasm_matches_native_bit_for_bit", () => {
  const nativeLines = readFileSync(casesPath, "utf8")
    .split("\n")
    .filter((line) => line.length > 0);
  assert.ok(nativeLines.length >= 10, "model parity cases are vacuous");
  const wasmLines = [];
  for (const [index, expected] of nativeLines.entries()) {
    const record = JSON.parse(expected);
    const input = JSON.parse(record.input);
    const args = [hexDecode(input.snapshot), input.spec, input.ctx];
    let result;
    try {
      result = { ok: wasm[input.kind](...args) };
    } catch (error) {
      result = {
        err: {
          code: error?.code ?? "",
          message: String(error?.message ?? error),
        },
      };
    }
    const actual = parityLine(record.input, result);
    wasmLines.push(actual);
    assert.strictEqual(actual, expected, `parity case ${index + 1} (${input.kind})`);
  }
  mkdirSync(dirname(wasmPath), { recursive: true });
  writeFileSync(wasmPath, `${wasmLines.join("\n")}\n`);
});
