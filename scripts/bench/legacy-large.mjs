#!/usr/bin/env node
// Builds the synthetic Epi Info 7 Access project measured by
// `legacy_import_large` (v1.1 plan Task 18). The input is the pinned,
// unmodified Sample.mdb fixture; the output copies it byte-for-byte,
// then appends Jet4 data pages for the `Epi10` view's base table
// (`Epi10`) and page table (`Epi105`) and expands those tables'
// type-0 usage/free bitmaps to cover the appended pages.
//
// The layout offsets are safe because the input's SHA-256 is verified
// before anything is written. Rows are sequential and deterministic —
// no randomness. Usage:
//
//   node scripts/bench/legacy-large.mjs [target rows] [output.mdb]
//
// mdbtools reads tables by scanning the pages named in the usage map;
// primary-key indexes are not used by the measured import path and are
// not extended by this low-level generator. That limitation is recorded
// in docs/perf/v1.1-legacy-import.md.

import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PAGE = 4096;
const ROW_COUNT_OFFSET = 0x0c;
const SAMPLE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../fixtures/legacy/samples/ei7/Sample/Sample.mdb',
);
const SAMPLE_SHA256 = 'c3f70af4aef2de572aadeb127e74661667642b325d9f0f2792f1e60e00f9078e';
const EXISTING_ROWS = 2152;
const DEFAULT_ROWS = 22_176; // 5,544-row largest committed sample table × 4.

/** `Epi10` is the view's base table; `Epi105` is its data page table.
 *  Table definition page and usage-bitmap container page are stable
 *  properties of the pinned Sample.mdb bytes. */
const TABLES = [
  { name: 'Epi10', tablePage: 166, usagePage: 167, makeRow: makeBaseRow },
  { name: 'Epi105', tablePage: 219, usagePage: 220, makeRow: makeDataRow },
];

function usage() {
  console.error('usage: node scripts/bench/legacy-large.mjs [target rows] [output.mdb]');
}

function guid(key) {
  return `00000000-0000-4000-8000-${key.toString(16).padStart(12, '0').slice(-12)}`;
}

function utf16le(text) {
  const out = Buffer.alloc(text.length * 2);
  for (let i = 0; i < text.length; i++) out.writeUInt16LE(text.charCodeAt(i), i * 2);
  return out;
}

/** Jet4 row for Epi10(UniqueKey i32, RECSTATUS i16, OldUniqueKey i32,
 *  GlobalRecordId text). All values are present, so the null bitmap's
 *  low four bits are set. */
function makeBaseRow(key) {
  const id = utf16le(guid(key));
  const row = Buffer.alloc(91);
  row.writeUInt16LE(4, 0);
  row.writeInt32LE(key, 2);
  row.writeInt16LE(1, 6);
  row.writeInt32LE(key, 8);
  id.copy(row, 12);
  row.writeUInt16LE(84, 84); // end of variable data
  row.writeUInt16LE(12, 86); // GlobalRecordId offset
  row.writeUInt16LE(1, 88); // one variable-width column
  row.writeUInt8(0x0f, 90);
  return row;
}

/** Jet4 row for Epi105(VAC, PRENATAL, CLUSTER, POPW, LOCATION as f64;
 *  UniqueKey i32; GlobalRecordId text). Values are deterministic
 *  arithmetic patterns chosen only to give the mapper realistic typed
 *  numeric work; they are not random. */
function makeDataRow(key) {
  const id = utf16le(guid(key));
  const row = Buffer.alloc(125);
  row.writeUInt16LE(7, 0);
  const values = [
    key % 2,
    key % 3,
    (key % 50) + 1,
    1000 + (key % 500) * 0.5,
    (key % 100) + 1,
  ];
  values.forEach((v, i) => row.writeDoubleLE(v, 2 + i * 8));
  row.writeInt32LE(key, 42);
  id.copy(row, 46);
  row.writeUInt16LE(118, 118);
  row.writeUInt16LE(46, 120);
  row.writeUInt16LE(1, 122);
  row.writeUInt8(0x7f, 124);
  return row;
}

/** A Jet4 data page owned by `tablePage`, with rows packed from the
 *  end and the row-offset table immediately after the row count. */
function makeDataPage(tablePage, rows) {
  const page = Buffer.alloc(PAGE);
  page.writeUInt16LE(0x0101, 0);
  page.writeUInt32LE(tablePage, 4);
  page.writeUInt16LE(rows.length, ROW_COUNT_OFFSET);
  let pos = PAGE;
  rows.forEach((row, i) => {
    pos -= row.length;
    row.copy(page, pos);
    page.writeUInt16LE(pos, ROW_COUNT_OFFSET + 2 + i * 2);
  });
  page.writeUInt16LE(pos - (ROW_COUNT_OFFSET + 2 + rows.length * 2), 2);
  return page;
}

/** Rows of a map-container page, using the Jet row-offset rule: row 0
 *  ends at the end of the page; row N ends where row N−1 starts. */
function containerRows(page) {
  const n = page.readUInt16LE(ROW_COUNT_OFFSET);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const start = page.readUInt16LE(ROW_COUNT_OFFSET + 2 + i * 2) & 0x3fff;
    const next = i === 0 ? PAGE : page.readUInt16LE(ROW_COUNT_OFFSET + i * 2) & 0x3fff;
    rows.push(Buffer.from(page.subarray(start, next)));
  }
  return rows;
}

/** Rebuild a map-container page after replacing one of its rows. The
 *  first 12 bytes (page type/owner) are preserved; row count, free
 *  space and row offsets are recomputed. */
function replaceContainerRows(original, rows) {
  const page = Buffer.alloc(PAGE);
  original.copy(page, 0, 0, ROW_COUNT_OFFSET);
  page.writeUInt16LE(rows.length, ROW_COUNT_OFFSET);
  let pos = PAGE;
  rows.forEach((row, i) => {
    pos -= row.length;
    if (pos < ROW_COUNT_OFFSET + 2 + rows.length * 2) {
      throw new Error('usage bitmap page does not have enough free space');
    }
    row.copy(page, pos);
    page.writeUInt16LE(pos, ROW_COUNT_OFFSET + 2 + i * 2);
  });
  page.writeUInt16LE(pos - (ROW_COUNT_OFFSET + 2 + rows.length * 2), 2);
  return page;
}

/** Type-0 page bitmap row: byte 0 is the type, bytes 1–4 the first
 *  page number, then one bit per page. Sample.mdb uses base zero for
 *  both tables, so extending the bitmap covers pages appended at EOF. */
function bitmapWithPages(original, pages, maxPage) {
  if (original[0] !== 0 || original.readUInt32LE(1) !== 0) {
    throw new Error('expected a type-0 bitmap with base page zero');
  }
  const out = Buffer.alloc(5 + Math.ceil((maxPage + 1) / 8));
  original.copy(out, 0, 0, Math.min(original.length, out.length));
  for (const page of pages) out[5 + (page >> 3)] |= 1 << (page & 7);
  return out;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.length > 2) {
    usage();
    process.exit(args.includes('--help') ? 0 : 2);
  }
  const targetRows = Number(args[0] ?? DEFAULT_ROWS);
  const output = resolve(args[1] ?? 'target/perf/legacy-large.mdb');
  if (!Number.isSafeInteger(targetRows) || targetRows <= EXISTING_ROWS) {
    throw new Error(`target rows must be an integer greater than ${EXISTING_ROWS}`);
  }

  const input = readFileSync(SAMPLE);
  const sha256 = createHash('sha256').update(input).digest('hex');
  if (sha256 !== SAMPLE_SHA256) {
    throw new Error(`Sample.mdb SHA-256 ${sha256} != pinned ${SAMPLE_SHA256}`);
  }
  if (input.length % PAGE !== 0) throw new Error('Sample.mdb is not page-aligned');

  let nextPage = input.length / PAGE;
  const appended = [];
  for (const table of TABLES) {
    let rows = [];
    const flush = () => {
      if (rows.length === 0) return;
      appended.push({ table, page: nextPage++, bytes: makeDataPage(table.tablePage, rows) });
      rows = [];
    };
    for (let key = EXISTING_ROWS + 1; key <= targetRows; key++) {
      const row = table.makeRow(key);
      const used = rows.reduce((n, r) => n + r.length, 0);
      const freeAfter = PAGE - (ROW_COUNT_OFFSET + 2 + (rows.length + 1) * 2) - used;
      if (freeAfter < row.length) flush();
      rows.push(row);
    }
    flush();
  }

  mkdirSync(dirname(output), { recursive: true });
  copyFileSync(SAMPLE, output);
  const out = Buffer.concat([readFileSync(output), ...appended.map((p) => p.bytes)]);
  const maxPage = nextPage - 1;

  for (const table of TABLES) {
    const pages = appended.filter((p) => p.table === table).map((p) => p.page);
    const offset = table.usagePage * PAGE;
    const container = out.subarray(offset, offset + PAGE);
    const rows = containerRows(container);
    if (rows.length !== 3) throw new Error(`${table.name}: expected 3 bitmap rows, got ${rows.length}`);
    rows[0] = bitmapWithPages(rows[0], pages, maxPage); // usage bitmap
    rows[1] = bitmapWithPages(rows[1], pages, maxPage); // free-space bitmap
    replaceContainerRows(container, rows).copy(out, offset);
    out.writeUInt32LE(targetRows, table.tablePage * PAGE + 16);
  }

  writeFileSync(output, out);
  const byTable = TABLES.map((table) => {
    const pages = appended.filter((p) => p.table === table).map((p) => p.page);
    return `${table.name}: ${pages.length} pages ${pages[0]}–${pages.at(-1)}`;
  }).join('; ');
  console.log(`${output}: ${targetRows} rows/table, ${out.length} bytes (${byTable})`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
