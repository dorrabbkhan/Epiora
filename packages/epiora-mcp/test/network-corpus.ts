import assert from 'node:assert/strict';
import { expectedCorpusCount, runCorpus } from './corpus-lib.ts';

const corpus = await runCorpus();
assert.equal(corpus.total, expectedCorpusCount());
console.log(`network corpus cases ${corpus.total}`);
