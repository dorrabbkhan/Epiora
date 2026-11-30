// TypeScript port of fixtures/ei7/parse.mjs (v1.1 Task 17): extracts
// every labelled number from an Epi Info 7 ROUTEOUT HTML file. The unit
// test compares the two parsers byte-for-byte on every committed HTML
// fixture; keep the scanner logic aligned with the fixture parser.

export type Labels = Record<string, string | null>;

export interface Ei7Value {
  label: string;
  key: string | null;
  text: string;
  value: number;
  decimals: number;
}

export interface Ei7Result {
  command: string;
  values: Ei7Value[];
}

interface ParsedNumber {
  text: string;
  value: number;
  decimals: number;
  marker: string | null;
}

interface Cell {
  text: string;
  span: number;
}

interface Table {
  caption: string;
  rows: Cell[][];
}

interface Context {
  stratum: string;
  block: string;
  caption: string;
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#\d+|#\w+|\w+);/g, (m, e: string) =>
    e.startsWith('#') ? String.fromCodePoint(Number(e.slice(1))) : (ENTITIES[e] ?? m),
  );
}

export function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

const NUM_RE = /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?),?(%?)(\s*\(([A-Za-z]+)\))?$/;

export function parseNumber(text: string): ParsedNumber | null {
  const m = NUM_RE.exec(text);
  if (!m) return null;
  const mantissa = (m[1] ?? '').replace(/,/g, '');
  const frac = mantissa.split('.')[1] ?? '';
  return {
    text,
    value: Number(mantissa),
    decimals: frac.length,
    marker: m[4] ?? null,
  };
}

const PLACEHOLDER_RE = /^(Undefined|NaN)\b/i;
const MARKER_RE = /\(([A-Za-z]+)\)\s*$/;
const BARE_PCT_RE = /^[+-]?\d+%$/;
const NAME_VALUE_RE = /^(.+?)\s*=\s*(.+)$/;
const NAMED_ROW_RE = /^(.*?)\s*=\s*$/;

export function tableBlocks(html: string): [number, number][] {
  const blocks: [number, number][] = [];
  const re = /<\/?table\b[^>]*>/gi;
  let depth = 0;
  let start = -1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m[0][1] === '/') {
      depth -= 1;
      if (depth === 0) blocks.push([start, re.lastIndex]);
    } else {
      if (depth === 0) start = m.index;
      depth += 1;
    }
  }
  return blocks;
}

export function parseTable(block: string): Table {
  const rows: Cell[][] = [];
  const trRe = /<tr\b[^>]*>/gi;
  const starts: [number, number][] = [];
  let tm: RegExpExecArray | null;
  while ((tm = trRe.exec(block)) !== null) starts.push([tm.index, trRe.lastIndex]);
  const caption = starts.length > 0 ? stripTags(block.slice(0, starts[0]![0])) : '';
  for (let r = 0; r < starts.length; r++) {
    const body = block.slice(starts[r]![1], r + 1 < starts.length ? starts[r + 1]![0] : block.length);
    const cells: Cell[] = [];
    const cellRe = /<(td|th)\b([^>]*)>/gi;
    let cm: RegExpExecArray | null;
    let prev: { end: number; span: number } | null = null;
    const flush = (upto: number) => {
      if (prev !== null) cells.push({ text: stripTags(body.slice(prev.end, upto)), span: prev.span });
    };
    while ((cm = cellRe.exec(body)) !== null) {
      flush(cm.index);
      const span = /colspan\s*=\s*["']?(\d+)/i.exec(cm[2] ?? '');
      prev = { end: cellRe.lastIndex, span: span ? Number(span[1]) : 1 };
    }
    flush(body.length);
    if (cells.length > 0) rows.push(cells);
  }
  return { caption, rows };
}

export function rowColumns(cells: Cell[], width: number): string[] {
  const cols = new Array<string>(width).fill('');
  let i = 0;
  for (const c of cells) {
    for (let k = 0; k < c.span && i < width; k++, i++) cols[i] = c.text;
  }
  return cols;
}

type DraftValue = Omit<Ei7Value, 'key'>;

function emit(values: DraftValue[], ctx: Context, label: string, parsed: ParsedNumber): void {
  const prefix = [ctx.stratum, ctx.block, ctx.caption].filter(Boolean).join(' ');
  const full = (prefix ? `${prefix}: ${label}` : label).replace(/\s+/g, ' ').trim();
  values.push({ label: full, text: parsed.text, value: parsed.value, decimals: parsed.decimals });
}

function updateContext(ctx: Context, caption: string): Context {
  const c = caption.trim();
  if (!c || c.startsWith('(')) return ctx;
  if (/^[\w.-]+\s*=/.test(c)) return { stratum: c, block: '', caption: ctx.caption };
  if (/summary/i.test(c)) return { stratum: '', block: c, caption: ctx.caption };
  return { ...ctx, block: c };
}

function isCrosstab(rows: Cell[][]): boolean {
  return rows.some((r) => r.length > 0 && /^(row|col)%$/i.test(r[0]!.text));
}

function parseCrosstab(table: Table, context: Context, values: DraftValue[]): void {
  const rows = table.rows;
  const ctx = { ...context, caption: table.caption };
  let headIdx = rows.findIndex((r) => r.some((c) => /^total$/i.test(c.text)));
  if (headIdx < 0) headIdx = 1;
  const head = rows[headIdx] ?? [];
  const rowVar = head[0]?.text || 'row';
  const colLevels: string[] = [];
  for (const c of head.slice(1)) {
    for (let k = 0; k < c.span; k++) colLevels.push(c.text);
  }
  let colVar = 'col';
  for (let i = headIdx - 1; i >= 0; i--) {
    const cell = rows[i]?.find((c) => c.text);
    if (cell) {
      colVar = cell.text;
      break;
    }
  }
  let level = '';
  for (const row of rows.slice(headIdx + 1)) {
    const first = row[0]?.text ?? '';
    const markerM = /^(row|col)%$/i.exec(first);
    if (!markerM) level = /^total$/i.test(first) ? 'Total' : (first || level);
    let col = 1;
    for (const c of row.slice(1)) {
      const n = parseNumber(c.text);
      if (n && level) {
        const lv = colLevels[col - 1] ?? `c${col}`;
        emit(values, ctx, `${rowVar}=${level} ${colVar}=${lv}${markerM ? ` ${first}` : ''}`, n);
      }
      col += c.span;
    }
  }
}

function parseStatTable(table: Table, context: Context, values: DraftValue[]): void {
  const rows = table.rows;
  const ctx = { ...context, caption: table.caption };
  const width = rows.reduce((max, row) => Math.max(max, row.reduce((a, c) => a + c.span, 0)), 0);
  if (width === 0) return;
  const headers = new Array<string>(width).fill('');
  let lastLabel = '';
  for (const row of rows) {
    const cols = rowColumns(row, width);
    const parsed = cols.map((c) => (BARE_PCT_RE.test(c) ? null : parseNumber(c)));
    const numericIdx = parsed.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
    const namedCells = cols.map((c, i) => {
      if (i === 0 || parsed[i] || !c) return null;
      const kv = NAME_VALUE_RE.exec(c);
      const num = kv ? parseNumber(kv[2] ?? '') : null;
      return num ? { name: kv?.[1] ?? '', num } : null;
    });
    const hasPlaceholder = cols.some((c) => PLACEHOLDER_RE.test(c));
    if (numericIdx.length === 0 && !namedCells.some(Boolean) && !hasPlaceholder) {
      cols.forEach((text, i) => {
        if (text) headers[i] = text;
      });
      continue;
    }
    const named = NAMED_ROW_RE.exec(cols[0] || lastLabel);
    const rowLabel = named ? (named[1] ?? '') : (cols[0] || lastLabel);
    if (cols[0]) lastLabel = cols[0];
    const markers = [...new Set(cols.slice(1).map((c) => MARKER_RE.exec(c)?.[1]).filter(Boolean))];
    const suffix = markers.length > 0 ? ` (${markers.join(' ')})` : '';
    for (let i = 1; i < width; i++) {
      const direct = parsed[i];
      const namedCell = namedCells[i];
      if (direct) {
        const colName = headers[i] || `col${i}`;
        emit(values, ctx, named ? rowLabel : `${rowLabel} ${colName}${suffix}`, direct);
      } else if (namedCell) {
        emit(values, ctx, namedCell.name, namedCell.num);
      }
    }
  }
}

function dedupeLabels(values: DraftValue[]): void {
  const seen = new Map<string, number>();
  for (const v of values) {
    const n = seen.get(v.label) ?? 0;
    seen.set(v.label, n + 1);
    if (n) v.label = `${v.label} (${n + 1})`;
  }
}

export function htmlSections(html: string): { command: string; seg: string }[] {
  const h3re = /<h3\b[^>]*>(.*?)<\/h3>/gi;
  const marks: { command: string; start: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = h3re.exec(html)) !== null) {
    marks.push({ command: stripTags(m[1] ?? ''), start: m.index, end: h3re.lastIndex });
  }
  return marks.map((mk, s) => ({
    command: mk.command,
    seg: html.slice(mk.end, s + 1 < marks.length ? marks[s + 1]!.start : html.length),
  }));
}

export function sectionValues(seg: string): DraftValue[] {
  const values: DraftValue[] = [];
  let pos = 0;
  let ctx: Context = { stratum: '', block: '', caption: '' };
  for (const [ts, te] of tableBlocks(seg)) {
    const gap = seg.slice(pos, ts).replace(/<p\b[^>]*>(.*?)<\/p\s*>/gi, (_m, inner: string) => {
      const kv = NAME_VALUE_RE.exec(stripTags(inner));
      const num = kv ? parseNumber(kv[2] ?? '') : null;
      if (num) emit(values, ctx, kv?.[1] ?? '', num);
      return ' ';
    });
    ctx = updateContext(ctx, stripTags(gap));
    const table = parseTable(seg.slice(ts, te));
    if (isCrosstab(table.rows)) parseCrosstab(table, ctx, values);
    else parseStatTable(table, ctx, values);
    pos = te;
  }
  dedupeLabels(values);
  return values;
}

/** `parseEi7Html(html, labels) -> Ei7Result[]` — the app-side spelling
 *  of the fixture parser's `parseHtml(...).outputs`. */
export function parseEi7Html(html: string, labels: Labels = {}): Ei7Result[] {
  return htmlSections(html).map(({ command, seg }) => ({
    command,
    values: sectionValues(seg).map((v) => ({ ...v, key: labels[v.label] ?? null })),
  }));
}
