#!/usr/bin/env node
// Records the Task 16 bridge fixtures. API responses are redacted while they
// are captured; REDCapR files are pinned upstream bytes and are never edited.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { curlRequest } from './curl.mjs';
import { createRedactor } from './redact.mjs';
import { redactXlsxPayload, redactZipPayload } from './archive-redact.mjs';
import { validateRedcapLayout } from './redcap-layout.mjs';
import { unzipEntries } from './tabular.mjs';

const REDCAP_COMMIT = '79a1d793a5a10e49aa141999efe6ceaae4f70a19';
const REDCAP_PROJECTS = {
  'validation-types-1': ['dictionary.csv', 'data.csv', 'project.xml'],
  longitudinal: ['arm.csv', 'event.csv', 'dictionary.csv', 'data.csv'],
  'longitudinal-with-repeating-instrument': ['dictionary.csv', 'data.csv'],
};

function parseArgs(argv) {
  const out = { fixtures: 'fixtures/bridge', redcap_commit: REDCAP_COMMIT };
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument ${argv[i]}`);
    const key = argv[i].slice(2).replaceAll('-', '_');
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for ${argv[i]}`);
    out[key] = value;
    i += 1;
  }
  return out;
}

function required(value, label) {
  if (!value) throw new Error(`missing required ${label}`);
  return value;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function scanZipDeep(bytes, label, redactor) {
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) return;
  for (const entry of unzipEntries(bytes)) {
    redactor.assertClean(entry.data, `${label}:${entry.name}`);
    if (entry.name.toLowerCase().endsWith('.xlsx') || entry.name.toLowerCase().endsWith('.zip')) {
      scanZipDeep(entry.data, `${label}:${entry.name}`, redactor);
    }
  }
}

function writeFixtureBinary(file, bytes, redactor) {
  redactor.assertClean(bytes, file);
  scanZipDeep(bytes, file, redactor);
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, bytes);
}

function hasEmailValue(value) {
  if (typeof value === 'string') return /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(value);
  if (Array.isArray(value)) return value.some(hasEmailValue);
  if (value && typeof value === 'object') return Object.values(value).some(hasEmailValue);
  return false;
}

function recordingEnvelope({ method, url, response }, redactor) {
  const rawBody = response.body;
  let parsed = null;
  let isJson = false;
  if (response.contentType.includes('json') || rawBody.subarray(0, 1).toString() === '{') {
    parsed = JSON.parse(rawBody.toString('utf8'));
    isJson = true;
    redactor.collect(parsed);
  }
  const body = isJson
    ? redactor.value(parsed)
    : { encoding: 'base64', sha256: sha256(rawBody), bytes: rawBody.length, data: rawBody.toString('base64') };
  return {
    request: { method, url: redactor.text(url) },
    response: {
      status: response.status,
      content_type: response.contentType,
      effective_url: redactor.text(response.effectiveUrl),
    },
    body,
  };
}

function writeRecorded(file, envelope, redactor) {
  const text = `${JSON.stringify(envelope, null, 2)}\n`;
  if (hasEmailValue(envelope)) throw new Error(`${file} still contains an email-shaped personal identifier`);
  redactor.assertClean(Buffer.from(text), file);
  writeJson(file, envelope);
}

function expectStatus(response, url, statuses = [200]) {
  if (!statuses.includes(response.status)) {
    throw new Error(`${url} returned HTTP ${response.status}`);
  }
}

function requestJson(request, redactor, recordedFile) {
  const response = curlRequest(request);
  expectStatus(response, request.url);
  const json = JSON.parse(response.body.toString('utf8'));
  writeRecorded(recordedFile, recordingEnvelope({ ...request, response }, redactor), redactor);
  return json;
}

function copyForm(source, destination) {
  if (!fs.existsSync(source)) throw new Error(`form definition ${source} does not exist`);
  ensureDir(path.dirname(destination));
  fs.copyFileSync(source, destination);
}

function recordKobo(config, redactor) {
  const projectDir = path.join(config.fixtures, 'kobo', 'epiora_bridge_kobo');
  const recordedDir = path.join(projectDir, 'recorded');
  ensureDir(recordedDir);
  copyForm(config.kobo_form_v1, path.join(projectDir, 'kobo_v1.xlsx'));
  copyForm(config.kobo_form_v2, path.join(projectDir, 'kobo_v2.xlsx'));

  const token = required(process.env[config.kobo_token_env || 'KOBO_TOKEN'], `${config.kobo_token_env || 'KOBO_TOKEN'} environment variable`);
  redactor.addSecret(token);
  const headers = { Authorization: `Token ${token}` };
  const assetUrl = `${config.kobo_server}/api/v2/assets/${config.kobo_asset}/`;
  const asset = requestJson({ method: 'GET', url: assetUrl, headers }, redactor, path.join(recordedDir, 'asset.json'));

  const dataBase = `${config.kobo_server}/api/v2/assets/${config.kobo_asset}/data/?limit=2`;
  let next = dataBase;
  let page = 0;
  let count = 0;
  while (next && page < 100) {
    page += 1;
    const body = requestJson(
      { method: 'GET', url: next, headers },
      redactor,
      path.join(recordedDir, `data-page-${String(page).padStart(3, '0')}.json`),
    );
    count += Array.isArray(body.results) ? body.results.length : 0;
    next = body.next;
  }

  const settingsListUrl = `${config.kobo_server}/api/v2/assets/${config.kobo_asset}/export-settings/`;
  const settingsList = requestJson({ method: 'GET', url: settingsListUrl, headers }, redactor, path.join(recordedDir, 'export-settings-list.json'));
  let setting = (settingsList.results || []).find((item) => item.name === 'epiora-task16');
  if (!setting) {
    const createBody = JSON.stringify({
      name: 'epiora-task16',
      export_settings: {
        lang: '_xml', type: 'xls', fields: [], group_sep: '/', multiple_select: 'both',
        include_media_url: false, xls_types_as_text: false, hierarchy_in_labels: false,
        fields_from_all_versions: true,
      },
    });
    const created = curlRequest({
      method: 'POST', url: settingsListUrl, headers, body: createBody,
      contentType: 'application/json',
    });
    expectStatus(created, settingsListUrl, [200, 201]);
    writeRecorded(path.join(recordedDir, 'export-settings-create.json'), recordingEnvelope({ method: 'POST', url: settingsListUrl, headers, response: created }, redactor), redactor);
    setting = JSON.parse(created.body.toString('utf8'));
  }
  const settingUrl = setting.url || `${settingsListUrl}${setting.uid}/`;
  const settingDetail = requestJson({ method: 'GET', url: settingUrl, headers }, redactor, path.join(recordedDir, 'export-settings.json'));
  if (!settingDetail.data_url_xlsx) throw new Error('Kobo export setting has no data_url_xlsx');

  const exportResponse = curlRequest({ method: 'GET', url: settingDetail.data_url_xlsx, headers });
  expectStatus(exportResponse, settingDetail.data_url_xlsx);
  const exportBytes = redactXlsxPayload(exportResponse.body, redactor);
  writeFixtureBinary(path.join(projectDir, 'export.xlsx'), exportBytes, redactor);
  writeRecorded(path.join(recordedDir, 'export-xlsx.json'), recordingEnvelope({ method: 'GET', url: settingDetail.data_url_xlsx, headers, response: { ...exportResponse, body: exportBytes } }, redactor), redactor);

  const formDownload = (asset.downloads || []).find((download) => download.format === 'xls')?.url || asset.xls_link;
  if (formDownload) {
    const formResponse = curlRequest({ method: 'GET', url: formDownload, headers });
    expectStatus(formResponse, formDownload);
    const formBytes = redactXlsxPayload(formResponse.body, redactor);
    writeRecorded(path.join(recordedDir, 'form-xlsx.json'), recordingEnvelope({ method: 'GET', url: formDownload, headers, response: { ...formResponse, body: formBytes } }, redactor), redactor);
  }
  return { submissions: count };
}

function resolveUrl(base, link) {
  return new URL(link, base).toString();
}

function recordOdk(config, redactor) {
  const projectDir = path.join(config.fixtures, 'odk', 'epiora_bridge_odk');
  const recordedDir = path.join(projectDir, 'recorded');
  ensureDir(recordedDir);
  copyForm(config.odk_form_file, path.join(projectDir, 'odk_v1.xlsx'));

  const email = required(process.env[config.odk_email_env || 'ODK_EMAIL'], `${config.odk_email_env || 'ODK_EMAIL'} environment variable`);
  const password = required(process.env[config.odk_password_env || 'ODK_PASSWORD'], `${config.odk_password_env || 'ODK_PASSWORD'} environment variable`);
  redactor.addSecret(password);
  const tls = {
    insecure: true,
    pinnedPubkey: required(process.env[config.odk_pin_env || 'ODK_TLS_PIN'], `${config.odk_pin_env || 'ODK_TLS_PIN'} environment variable`),
  };
  const base = `${config.odk_server}/v1/projects/${config.odk_project}`;
  const formBase = `${base}/forms/${config.odk_form}`;
  const loginBody = JSON.stringify({ email, password });
  const sessionResponse = curlRequest({
    method: 'POST', url: `${config.odk_server}/v1/sessions`, body: loginBody,
    contentType: 'application/json', ...tls,
  });
  expectStatus(sessionResponse, `${config.odk_server}/v1/sessions`);
  const session = JSON.parse(sessionResponse.body.toString('utf8'));
  redactor.addSecret(session.token);
  redactor.addSecret(session.csrf);
  writeRecorded(path.join(recordedDir, 'session.json'), recordingEnvelope({ method: 'POST', url: `${config.odk_server}/v1/sessions`, response: sessionResponse }, redactor), redactor);
  const headers = { Authorization: `Bearer ${session.token}` };

  requestJson({ method: 'GET', url: base, headers, ...tls }, redactor, path.join(recordedDir, 'project.json'));
  const forms = requestJson({ method: 'GET', url: `${base}/forms`, headers, ...tls }, redactor, path.join(recordedDir, 'forms.json'));
  if (!forms.some((form) => form.xmlFormId === config.odk_form)) throw new Error(`ODK form ${config.odk_form} is not in the project form list`);
  requestJson({ method: 'GET', url: formBase, headers, ...tls }, redactor, path.join(recordedDir, 'form.json'));

  const formXlsx = curlRequest({ method: 'GET', url: `${formBase}.xlsx`, headers, ...tls });
  expectStatus(formXlsx, `${formBase}.xlsx`);
  const formXlsxBytes = redactXlsxPayload(formXlsx.body, redactor);
  writeRecorded(path.join(recordedDir, 'form-xlsx.json'), recordingEnvelope({ method: 'GET', url: `${formBase}.xlsx`, headers, response: { ...formXlsx, body: formXlsxBytes } }, redactor), redactor);

  const submissions = requestJson({ method: 'GET', url: `${formBase}/submissions`, headers, ...tls }, redactor, path.join(recordedDir, 'submissions.json'));
  if (!Array.isArray(submissions) || submissions.length === 0) throw new Error('ODK submissions response is empty');

  const memberLinks = [];
  let odataUrl = `${formBase}.svc/Submissions?$top=2`;
  let page = 0;
  while (odataUrl && page < 100) {
    page += 1;
    const body = requestJson(
      { method: 'GET', url: odataUrl, headers, ...tls },
      redactor,
      path.join(recordedDir, `odata-submissions-page-${String(page).padStart(3, '0')}.json`),
    );
    for (const row of body.value || []) {
      const system = row.__system || {};
      if (Number(system.attachmentsPresent || 0) !== 0 || Number(system.attachmentsExpected || 0) !== 0) {
        throw new Error('ODK submission set is not media-free');
      }
      for (const [key, link] of Object.entries(row)) {
        if (key === 'members@odata.navigationLink' && typeof link === 'string') memberLinks.push(resolveUrl(odataUrl, link));
      }
    }
    odataUrl = body['@odata.nextLink'] ? resolveUrl(odataUrl, body['@odata.nextLink']) : null;
  }
  [...new Set(memberLinks)].forEach((firstLink, memberIndex) => {
    let link = firstLink;
    let memberPage = 0;
    while (link && memberPage < 100) {
      memberPage += 1;
      const file = path.join(recordedDir, `odata-members-${String(memberIndex + 1).padStart(3, '0')}-page-${String(memberPage).padStart(3, '0')}.json`);
      const body = requestJson({ method: 'GET', url: link, headers, ...tls }, redactor, file);
      link = body['@odata.nextLink'] ? resolveUrl(link, body['@odata.nextLink']) : null;
    }
  });

  const zipUrl = `${formBase}/submissions.csv.zip?attachments=false`;
  const zipResponse = curlRequest({ method: 'GET', url: zipUrl, headers, ...tls });
  expectStatus(zipResponse, zipUrl);
  const redactedZip = redactZipPayload(zipResponse.body, redactor);
  writeFixtureBinary(path.join(projectDir, 'submissions.csv.zip'), redactedZip, redactor);
  const sanitizedResponse = { ...zipResponse, body: redactedZip };
  writeRecorded(path.join(recordedDir, 'submissions-csv-zip.json'), recordingEnvelope({ method: 'GET', url: zipUrl, headers, response: sanitizedResponse }, redactor), redactor);
  return { submissions: submissions.length, odataPages: page };
}

function recordRedcap(config, redactor) {
  const root = path.join(config.fixtures, 'redcap');
  const summary = {};
  for (const [project, names] of Object.entries(REDCAP_PROJECTS)) {
    const projectDir = path.join(root, project);
    const recordedDir = path.join(projectDir, 'recorded');
    ensureDir(recordedDir);
    const files = {};
    const manifest = [];
    for (const name of names) {
      const url = `https://raw.githubusercontent.com/OuhscBbmc/REDCapR/${config.redcap_commit}/inst/test-data/projects/${project}/${name}`;
      const response = curlRequest({ method: 'GET', url });
      expectStatus(response, url);
      files[name] = response.body;
      writeFixtureBinary(path.join(projectDir, name), response.body, redactor);
      manifest.push({
        file: name, url, status: response.status, content_type: response.contentType,
        sha256: sha256(response.body), bytes: response.body.length,
      });
    }
    validateRedcapLayout(project, files);
    writeJson(path.join(recordedDir, 'fetch.json'), {
      source: 'https://github.com/OuhscBbmc/REDCapR',
      commit: config.redcap_commit,
      licence: 'MIT; copyright REDCapR authors',
      files: manifest,
    });
    summary[project] = manifest;
  }
  return summary;
}

function main() {
  const config = parseArgs(process.argv.slice(2));
  config.fixtures = path.resolve(config.fixtures);
  required(config.kobo_server, '--kobo-server');
  const hostnames = [...new Set([
    new URL(config.kobo_server).hostname,
    'eu.kobotoolbox.org', 'kc-eu.kobotoolbox.org', 'ee-eu.kobotoolbox.org',
    ...(config.odk_server ? [new URL(config.odk_server).hostname] : []),
  ])];
  const redactor = createRedactor({ hostnames });
  required(config.kobo_asset, '--kobo-asset');
  required(config.kobo_form_v1, '--kobo-form-v1');
  required(config.kobo_form_v2, '--kobo-form-v2');
  required(config.odk_server, '--odk-server');
  required(config.odk_project, '--odk-project');
  required(config.odk_form, '--odk-form');
  required(config.odk_form_file, '--odk-form-file');

  const kobo = recordKobo(config, redactor);
  const odk = recordOdk(config, redactor);
  const redcap = recordRedcap(config, redactor);
  console.log(JSON.stringify({
    kobo: { submissions: kobo.submissions },
    odk: { submissions: odk.submissions, odataPages: odk.odataPages },
    redcap: Object.fromEntries(Object.entries(redcap).map(([project, files]) => [project, files.length])),
  }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(`record.mjs: ${error.message}`);
  process.exit(1);
}
