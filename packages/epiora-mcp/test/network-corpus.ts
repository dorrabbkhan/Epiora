import assert from 'node:assert/strict';
import { expectedCorpusCount, runCorpus } from './corpus-lib.ts';

const count = await runCorpus();
assert.ok(count >= expectedCorpusCount());
console.log(`network corpus cases ${count}`);
