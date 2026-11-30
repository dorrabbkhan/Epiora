import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseEi7Html } from './ei7-parse';

const FIXTURES = join(process.cwd(), '..', 'fixtures', 'ei7');
const labels = JSON.parse(readFileSync(join(FIXTURES, 'labels.json'), 'utf8')) as Record<string, string | null>;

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
      const ts = () => parseEi7Html(html, labels);
      let mjsOut: unknown;
      let mjsError: unknown;
      try {
        mjsOut = parseHtml(html, labels).outputs;
      } catch (e) {
        mjsError = e;
      }
      if (mjsError !== undefined) {
        expect(ts, file).toThrow((mjsError as Error).message);
      } else {
        expect(ts(), file).toEqual(mjsOut);
      }
    }
  });
});
