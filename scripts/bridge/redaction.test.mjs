import test from 'node:test';
import assert from 'node:assert/strict';

import { cell, unzipEntries, zipTables, zipWrite } from './tabular.mjs';
import { createRedactor } from './redact.mjs';
import { redactZipPayload } from './archive-redact.mjs';

test('zip payload redaction collects personal values from person-named csv columns', () => {
  const redactor = createRedactor({ secrets: ['secret-token'] });
  const input = zipWrite([
    ['data.csv', Buffer.from('household_id,SubmitterName,_submitted_by\n1,Unique Submitter Person,kobo_user\n')],
  ]);
  const output = redactZipPayload(input, redactor);
  const entries = new Map(unzipEntries(output).map((entry) => [entry.name, entry.data.toString('utf8')]));
  assert.equal(entries.get('data.csv'), 'household_id,SubmitterName,_submitted_by\n1,<redacted-person>,<redacted-person>\n');
});

test('recorder redaction removes secrets, hosts and personal identifiers before writing', () => {
  const redactor = createRedactor({ secrets: ['secret-token'], hostnames: ['odk.example.test'] });
  const input = {
    token: 'secret-token',
    nested: { url: 'https://odk.example.test/v1', submitterName: 'person@example.org' },
  };
  redactor.collect(input);
  const output = redactor.value(input);
  assert.equal(output.token, '<redacted-secret>');
  assert.equal(output.nested.url, 'https://<redacted-host>/v1');
  assert.equal(output.nested.submitterName, '<redacted-person>');
  assert.throws(() => redactor.assertClean(Buffer.from('secret-token')), /forbidden plaintext/);
});

test('recorder redaction replaces submitter and webform capability ids structurally', () => {
  const redactor = createRedactor({ hostnames: ['kobo.example.test'] });
  const input = {
    deployment__links: {
      url: 'https://kobo.example.test/PUBLIC',
      single_url: 'https://kobo.example.test/single/PUBLIC',
      single_once_url: 'https://kobo.example.test/single/ONCE',
      offline_url: 'https://kobo.example.test/x/PUBLIC',
      preview_url: 'https://kobo.example.test/preview/PUBLIC',
      iframe_url: 'https://kobo.example.test/i/PUBLIC',
      single_iframe_url: 'https://kobo.example.test/single/i/PUBLIC',
      single_once_iframe_url: 'https://kobo.example.test/single/i/ONCE',
    },
    api_link: { url: 'https://kobo.example.test/api/v2/assets/abc/' },
    enketoId: 'enketo-plain',
    enketoOnceId: 'enketo-once-plain',
    nested: {
      __system: { submitterId: '42' },
      currentVersion: { submitterId: 42 },
      legacy: { SubmitterID: '42' },
      otherSubmitter: { submitterId: '7' },
      otherSubmitterNote: '42',
    },
  };
  redactor.collect(input);
  const output = redactor.value(input);
  for (const [key, value] of Object.entries(output.deployment__links)) assert.equal(value, '<redacted-secret>', key);
  assert.equal(output.api_link.url, 'https://<redacted-host>/api/v2/assets/abc/');
  assert.equal(output.enketoId, '<redacted-secret>');
  assert.equal(output.enketoOnceId, '<redacted-secret>');
  const odataId = output.nested.__system.submitterId;
  assert.match(odataId, /^<redacted-submitter-id-\d+>$/);
  assert.equal(output.nested.currentVersion.submitterId, odataId);
  assert.equal(output.nested.legacy.SubmitterID, odataId);
  assert.match(output.nested.otherSubmitter.submitterId, /^<redacted-submitter-id-\d+>$/);
  assert.notEqual(output.nested.otherSubmitter.submitterId, odataId);
  assert.equal(output.nested.otherSubmitterNote, '42');
});

test('zip payload redaction rewrites only submitter id csv cells with stable placeholders', () => {
  const redactor = createRedactor();
  const input = zipWrite([
    ['data.csv', Buffer.from('household_id,SubmitterID,other_numeric\n6,6,6\n7,6,8\n')],
  ]);
  const output = redactZipPayload(input, redactor);
  const [table] = zipTables(output);
  const submitter = table.headers.findIndex((header) => header.toLowerCase() === 'submitterid');
  assert.ok(submitter >= 0);
  const placeholder = cell(table, 0, submitter);
  assert.match(placeholder, /^<redacted-submitter-id-\d+>$/);
  assert.equal(cell(table, 1, submitter), placeholder);
  assert.equal(redactor.value({ submitterId: '6' }).submitterId, placeholder);
  assert.deepEqual(table.rows.map((_, row) => cell(table, row, 0)), ['6', '7']);
  assert.deepEqual(table.rows.map((_, row) => cell(table, row, 2)), ['6', '8']);
});

test('zip payload redaction is idempotent over existing redaction placeholders', () => {
  const input = zipWrite([['data.csv', Buffer.from('_submitted_by,contact\n<redacted-person>,<redacted-email>\n')]]);
  const output = redactZipPayload(input, createRedactor());
  const [table] = zipTables(output);
  assert.deepEqual(table.rows, [['<redacted-person>', '<redacted-email>']]);
});
