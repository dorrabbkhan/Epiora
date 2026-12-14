// Recursive redaction for recorded bridge API responses. Redaction is part of
// capture rather than post-commit cleanup: secret values never reach fixture
// files in the first place.

const SECRET_KEYS = new Set([
  'token', 'csrf', 'password', 'authorization', 'cookie', 'set-cookie', 'access_token', 'refresh_token',
]);
const PERSON_KEYS = new Set([
  'owner', 'owner__username', 'owner_label', 'created_by', 'last_modified_by', 'submittername',
  'submitter_name', 'username', 'useragent', 'user_agent', 'deviceid', 'device_id', 'email',
  '_submitted_by', '_submission__submitted_by',
]);
const ENKETO_KEYS = new Set(['enketoid', 'enketoonceid']);
const SUBMITTER_PLACEHOLDER = /^<redacted-submitter-id-\d+>$/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function normalizedKey(key) {
  return String(key).toLowerCase().replace(/[\s_-]+/g, '');
}

function isSubmitterIdKey(key) {
  return normalizedKey(key) === 'submitterid';
}

function isDeploymentLinksKey(key) {
  return normalizedKey(key) === 'deploymentlinks';
}

export function createRedactor({ secrets = [], hostnames = [] } = {}) {
  const secretSet = new Set(secrets.filter(Boolean));
  const sensitiveText = new Set();
  const submitterIds = new Map();
  const submitterId = (input) => {
    if (input === null || input === undefined || input === '') return input;
    const raw = String(input).trim();
    if (!raw) return input;
    if (SUBMITTER_PLACEHOLDER.test(raw)) return raw;
    if (!submitterIds.has(raw)) submitterIds.set(raw, `<redacted-submitter-id-${submitterIds.size + 1}>`);
    return submitterIds.get(raw);
  };
  const collect = (value, key = '') => {
    if (typeof value === 'string' || typeof value === 'number') {
      const trimmed = String(value).trim();
      if (PERSON_KEYS.has(key.toLowerCase()) && trimmed && !/^<redacted-[a-z-]+>$/.test(trimmed)) sensitiveText.add(trimmed);
      if (isSubmitterIdKey(key)) submitterId(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) collect(item, key);
      return;
    }
    if (value && typeof value === 'object') {
      for (const [childKey, child] of Object.entries(value)) collect(child, childKey);
    }
  };
  const text = (input) => {
    let out = String(input);
    for (const host of [...hostnames].filter(Boolean).sort((a, b) => b.length - a.length)) {
      out = out.split(host).join('<redacted-host>');
    }
    for (const secret of [...secretSet].filter(Boolean).sort((a, b) => b.length - a.length)) {
      out = out.split(secret).join('<redacted-secret>');
    }
    for (const sensitive of [...sensitiveText].filter(Boolean).sort((a, b) => b.length - a.length)) {
      out = out.split(sensitive).join('<redacted-person>');
    }
    out = out.replace(EMAIL, '<redacted-email>');
    return out;
  };
  const value = (input, key = '', ancestors = []) => {
    const lower = key.toLowerCase();
    if (SECRET_KEYS.has(lower)) return '<redacted-secret>';
    if (PERSON_KEYS.has(lower)) return '<redacted-person>';
    if (ENKETO_KEYS.has(normalizedKey(key)) && input !== null && input !== undefined) return '<redacted-secret>';
    if (isSubmitterIdKey(key)) return submitterId(input);
    if (typeof input === 'string') {
      if (ancestors.some(isDeploymentLinksKey)) return '<redacted-secret>';
      return text(input);
    }
    if (Array.isArray(input)) return input.map((item) => value(item, key, ancestors));
    if (input && typeof input === 'object') {
      return Object.fromEntries(Object.entries(input).map(([childKey, child]) => [
        childKey,
        value(child, childKey, [...ancestors, key]),
      ]));
    }
    return input;
  };
  const forbiddenStrings = () => [
    ...[...secretSet].filter(Boolean),
    ...[...hostnames].filter(Boolean),
    ...[...sensitiveText].filter(Boolean),
  ];
  const assertClean = (bytes, fileLabel = 'output') => {
    const asText = Buffer.from(bytes).toString('latin1');
    if (forbiddenStrings().some((needle) => needle && asText.includes(needle))) {
      throw new Error(`${fileLabel} contains a forbidden plaintext secret, hostname or personal identifier`);
    }
  };
  const addSecret = (secret) => {
    if (secret) secretSet.add(String(secret));
  };
  return { collect, text, value, assertClean, forbiddenStrings, addSecret, submitterId };
}

export function redactTextPayload(input, redactor) {
  return redactor.text(input);
}
