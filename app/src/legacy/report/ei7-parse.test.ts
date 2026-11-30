import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseEi7Html } from './ei7-parse';

const FIXTURES = join(process.cwd(), '..', 'fixtures', 'ei7');
const labels = JSON.parse(readFileSync(join(FIXTURES, 'labels.json'), 'utf8')) as Record<string, string | null>;

// parse.mjs is owner-owned fixture tooling. The TypeScript app port
// must not reproduce its empty-table crash; whether parse.mjs itself
// changes is the owner's follow-up call.
const KNOWN_MJS_EMPTY_TABLE_CRASHES = new Set(['select_sort.html']);

type MjsParser = (html: string, labels: Record<string, string | null>) => {
  outputs: unknown[];
};

async function loadMjsParser(): Promise<MjsParser> {
  const mod = (await import(pathToFileURL(join(FIXTURES, 'parse.mjs')).href)) as {
    parseHtml: MjsParser;
  };
  return mod.parseHtml;
}

function htmlFixtures(): string[] {
  const root = readdirSync(FIXTURES)
    .filter((name) => name.endsWith('.html'))
    .map((name) => join(FIXTURES, name));
  const v11dir = join(FIXTURES, 'v11');
  const v11 = readdirSync(v11dir)
    .filter((name) => name.endsWith('.html'))
    .map((name) => join(v11dir, name));
  return [...root, ...v11].sort();
}

describe('ei7-parse TypeScript port', () => {
  it('ts_parser_agrees_with_mjs_on_all_fixtures', async () => {
    const parseHtml = await loadMjsParser();
    const files = htmlFixtures();
    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      const html = readFileSync(file, 'utf8');
      let mjsOut: unknown;
      let mjsError: unknown;
      try {
        mjsOut = parseHtml(html, labels).outputs;
      } catch (e) {
        mjsError = e;
      }
      if (mjsError === undefined) {
        expect(parseEi7Html(html, labels), file).toEqual(mjsOut);
        continue;
      }

      const name = basename(file);
      expect(KNOWN_MJS_EMPTY_TABLE_CRASHES.has(name), `${name}: unowned mjs crash`).toBe(true);
      const ts = parseEi7Html(html, labels);
      if (name === 'select_sort.html') {
        const freq = ts.filter((output) => output.command === 'FREQ MASHEDPOTA');
        expect(freq).toHaveLength(4);
        // The empty frequency table contributes no category rows; its
        // displayed Total row remains.
        const categoryRows = freq[3]?.values.filter((value) =>
          /^\d+ (Frequency|Percent|Cum\. Percent)$/.test(value.label));
        expect(categoryRows).toEqual([]);
        expect(freq[3]?.values.find((value) => value.label === 'Total Frequency')).toMatchObject({
          text: '0',
          value: 0,
        });
      }
    }
  });
});
