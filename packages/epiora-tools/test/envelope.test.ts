import test from 'node:test';
import assert from 'node:assert/strict';
import { validationLinks } from '../src/envelope.ts';

test('validationLinks uses the Netlify validation origin and encodes the statistic fragment', () => {
  const receipt = { validation: [{ statistic: 'freq.categories[].percent' }] };
  assert.deepEqual(validationLinks(receipt), {
    'freq.categories[].percent': 'https://epiora-dev.netlify.app/validation#freq.categories%5B%5D.percent',
  });
});
