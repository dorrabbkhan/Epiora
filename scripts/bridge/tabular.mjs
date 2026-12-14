// Small dependency-free CSV, ZIP and XLSX readers for the bridge fixtures.
// They intentionally implement only the documented export shapes Epiora
// consumes; no product mapper code is used here.

import { deflateRawSync, inflateRawSync } from 'node:zlib';

const ZIP_EOCD = 0x06054b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_LOCAL = 0x04034b50;

export function unzipEntries(bytes) {
  const buffer = Buffer.from(bytes);
  let eocd = -1;
  const min = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === ZIP_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip end of central directory not found');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== ZIP_CENTRAL) throw new Error('zip central directory is corrupt');
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (compressedSize === 0xffffffff || size === 0xffffffff) {
      throw new Error(`zip64 member ${name} is not supported`);
    }
    if (buffer.readUInt32LE(localOffset) !== ZIP_LOCAL) throw new Error(`zip local header for ${name} is corrupt`);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(start, start + compressedSize);
    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = inflateRawSync(compressed);
    else throw new Error(`zip member ${name} uses unsupported compression method ${method}`);
    if (data.length !== size) throw new Error(`zip member ${name} has a truncated payload`);
    entries.push({ name, data });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

let crcTable = null;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function zipWrite(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, input] of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const data = Buffer.isBuffer(input) ? input : Buffer.from(input);
    const compressed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(ZIP_LOCAL, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(33, 12); // 1980-01-01 00:00:00, deterministic output
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBytes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(ZIP_CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(33, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBytes);
    offset += local.length + nameBytes.length + compressed.length;
  }
  const centralStart = offset;
  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(ZIP_EOCD, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(centralStart, 16);
  return Buffer.concat([...localParts, central, end]);
}

function parseCsvText(text, delimiter) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let hasCell = false;
  const pushCell = () => {
    row.push(cell);
    cell = '';
    hasCell = false;
  };
  const pushRow = () => {
    pushCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') {
      quoted = true;
      hasCell = true;
    } else if (ch === delimiter) {
      pushCell();
      hasCell = true;
    } else if (ch === '\n') {
      pushRow();
      hasCell = false;
    } else if (ch !== '\r') {
      cell += ch;
      hasCell = true;
    }
  }
  if (quoted) throw new Error('csv has an unterminated quoted cell');
  if (hasCell || row.length > 0 || cell !== '') pushRow();
  return rows;
}

function detectDelimiter(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const commas = (first.match(/,/g) || []).length;
  const semicolons = (first.match(/;/g) || []).length;
  return semicolons > commas ? ';' : ',';
}

export function csvTable(name, bytes, delimiter = 'auto') {
  let text = Buffer.from(bytes).toString('utf8');
  if (text.startsWith('\ufeff')) text = text.slice(1);
  const d = delimiter === 'auto' ? detectDelimiter(text) : delimiter;
  const rows = parseCsvText(text, d).filter((r, i) => i === 0 || r.some((c) => c !== ''));
  if (rows.length === 0) return { name, headers: [], rows: [] };
  const headers = rows[0].map((h) => h.trim());
  const data = rows.slice(1).map((r, index) => {
    if (r.length !== headers.length) {
      throw new Error(`${name} row ${index + 2} has ${r.length} cells, expected ${headers.length}`);
    }
    return r;
  });
  return { name, headers, rows: data };
}

function xmlDecode(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity) => {
    if (entity === 'amp') return '&';
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    const code = entity.startsWith('#x') ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return String.fromCodePoint(code);
  });
}

function attrs(text) {
  const out = {};
  for (const match of text.matchAll(/([:\w-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    out[match[1]] = xmlDecode(match[3] ?? match[4] ?? '');
  }
  return out;
}

function sharedStrings(entries) {
  const file = entries.find((e) => e.name === 'xl/sharedStrings.xml');
  if (!file) return [];
  const xml = file.data.toString('utf8');
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => (
    [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlDecode(t[1])).join('')
  ));
}

const BUILTIN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22,
  27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

function dateStyles(entries) {
  const file = entries.find((e) => e.name === 'xl/styles.xml');
  if (!file) return [];
  const xml = file.data.toString('utf8');
  const custom = new Map();
  for (const match of xml.matchAll(/<numFmt\b([^>]*)\/>/g)) {
    const a = attrs(match[1]);
    const code = (a.formatCode || '').toLowerCase().replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '');
    custom.set(Number(a.numFmtId), /[ymdh]/.test(code));
  }
  const section = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
  if (!section) return [];
  return [...section[1].matchAll(/<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g)].map((match) => {
    const id = Number(attrs(match[1]).numFmtId || 0);
    return BUILTIN_DATE_FORMATS.has(id) || custom.get(id) === true;
  });
}

export function excelSerialToIso(serial) {
  if (!Number.isFinite(serial)) return '';
  const whole = Math.trunc(serial);
  if (whole === 60) return '';
  const days = whole - (whole < 60 ? 25568 : 25569);
  const date = daysToIso(days);
  const fraction = serial - whole;
  if (fraction === 0) return date;
  const seconds = Math.round(fraction * 86400);
  if (seconds < 0 || seconds >= 86400) return date;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function daysToIso(z) {
  const zz = z + 719468;
  const era = Math.floor((zz >= 0 ? zz : zz - 146096) / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y0 = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = y0 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function columnIndex(ref) {
  const letters = (ref.match(/^[A-Z]+/i) || ['A'])[0].toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

function cellText(cellXml, cellAttrs, shared, styles) {
  const type = cellAttrs.t || 'n';
  if (type === 'inlineStr') {
    return [...cellXml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => xmlDecode(m[1])).join('');
  }
  const value = (cellXml.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1];
  if (value === undefined) return '';
  const raw = xmlDecode(value);
  if (type === 's') return shared[Number(raw)] ?? '';
  if (type === 'str' || type === 'd') return raw;
  if (type === 'b') return raw === '1' ? 'true' : 'false';
  if (type === 'e') return '';
  const style = Number(cellAttrs.s || 0);
  const numeric = Number(raw);
  if (styles[style] && Number.isFinite(numeric)) return excelSerialToIso(numeric);
  return raw;
}

function sheetRows(xml, shared, styles) {
  const sparseRows = [];
  let width = 0;
  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const sparse = new Map();
    let implicit = 0;
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = attrs(cellMatch[1]);
      const col = a.r ? columnIndex(a.r) : implicit;
      implicit = col + 1;
      sparse.set(col, cellText(cellMatch[2] || '', a, shared, styles));
      width = Math.max(width, col + 1);
    }
    sparseRows.push(sparse);
  }
  return sparseRows.map((sparse) => Array.from({ length: width }, (_, i) => sparse.get(i) ?? ''));
}

function tableFromRows(name, rows) {
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c === '')) rows.pop();
  if (rows.length === 0) return { name, headers: [], rows: [] };
  return {
    name,
    headers: rows[0].map((h) => h.trim()),
    rows: rows.slice(1),
  };
}

export function xlsxTables(bytes) {
  const entries = unzipEntries(bytes);
  const shared = sharedStrings(entries);
  const styles = dateStyles(entries);
  const workbookEntry = entries.find((e) => e.name === 'xl/workbook.xml');
  const relsEntry = entries.find((e) => e.name === 'xl/_rels/workbook.xml.rels');
  if (!workbookEntry || !relsEntry) throw new Error('xlsx workbook parts are missing');
  const relTargets = new Map();
  for (const match of relsEntry.data.toString('utf8').matchAll(/<Relationship\b([^>]*)\/>/g)) {
    const a = attrs(match[1]);
    let target = (a.Target || '').replace(/^\//, '');
    if (!target.startsWith('xl/')) target = `xl/${target}`;
    relTargets.set(a.Id, target.replace(/\/\.\//g, '/'));
  }
  const tables = [];
  const workbook = workbookEntry.data.toString('utf8');
  for (const match of workbook.matchAll(/<sheet\b([^>]*)\/>/g)) {
    const a = attrs(match[1]);
    const rid = a['r:id'] || a.id;
    const target = relTargets.get(rid);
    const entry = entries.find((e) => e.name === target);
    if (!entry) throw new Error(`xlsx sheet ${a.name} target ${target} is missing`);
    tables.push(tableFromRows(a.name, sheetRows(entry.data.toString('utf8'), shared, styles)));
  }
  return tables;
}

export function zipTables(bytes) {
  return unzipEntries(bytes)
    .filter((entry) => !entry.name.endsWith('/') && entry.name.toLowerCase().endsWith('.csv'))
    .map((entry) => {
      const leaf = entry.name.split(/[\\/]/).pop();
      return csvTable(leaf.replace(/\.csv$/i, ''), entry.data);
    });
}

export function findColumn(table, source) {
  const wanted = source.trim();
  if (!wanted) return undefined;
  let index = table.headers.indexOf(wanted);
  if (index >= 0) return index;
  const normal = normalise(wanted);
  index = table.headers.findIndex((h) => normalise(h) === normal);
  if (index >= 0) return index;
  if (/[/\\]/.test(wanted)) {
    const leaf = normalise(wanted.split(/[/\\]/).pop());
    index = table.headers.findIndex((h) => normalise(h.split(/[/\\]/).pop()) === leaf);
    if (index >= 0) return index;
  }
  return undefined;
}

export function normalise(s) {
  return s.trim().toLowerCase().replace(/[/\\\- ]/g, '_');
}

export function cell(table, row, column) {
  return table.rows[row]?.[column] ?? '';
}
