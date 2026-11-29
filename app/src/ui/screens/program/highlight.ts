// Token classes for the textarea-backed program editor (v1.1 Task
// 16). Highlighting is intentionally lexical and small: the worker's
// parse/plan pass remains the authority for errors and unsupported
// commands.
export interface HighlightToken {
  text: string;
  kind: 'keyword' | 'comment' | 'string' | 'plain';
}

const KEYWORDS = new Set([
  'READ', 'SELECT', 'CANCEL', 'SORT', 'DEFINE', 'UNDEFINE', 'ASSIGN', 'LET',
  'RECODE', 'IF', 'THEN', 'ELSE', 'END', 'DELETE', 'UNDELETE', 'MERGE',
  'RELATE', 'SUMMARIZE', 'WRITE', 'RUNPGM', 'FREQ', 'TABLES', 'MEANS', 'LIST',
  'DISPLAY', 'SET', 'KEYVARS', 'GRAPH', 'MATCH', 'ENTER', 'QUIT', 'EXIT',
]);

/** Split one line into display tokens; never throws on partial input. */
export function highlightLine(line: string): HighlightToken[] {
  if (/^\s*\*/.test(line)) return [{ text: line, kind: 'comment' }];
  const out: HighlightToken[] = [];
  const re = /"[^"]*"|'[^']*'|\[|\]|[A-Za-z_][A-Za-z0-9_]*|\s+|./g;
  for (const m of line.matchAll(re)) {
    const text = m[0];
    const kind = /^["']/.test(text)
      ? 'string'
      : KEYWORDS.has(text.toUpperCase())
        ? 'keyword'
        : 'plain';
    out.push({ text, kind });
  }
  return out.length === 0 ? [{ text: ' ', kind: 'plain' }] : out;
}
