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
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function createRedactor({ secrets = [], hostnames = [] } = {}) {
  const secretSet = new Set(secrets.filter(Boolean));
  const sensitiveText = new Set();
  const collect = (value, key = '') => {
    if (typeof value === 'string') {
      if (PERSON_KEYS.has(key.toLowerCase()) && value.trim()) sensitiveText.add(value.trim());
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
  const value = (input, key = '') => {
    const lower = key.toLowerCase();
    if (SECRET_KEYS.has(lower)) return '<redacted-secret>';
    if (PERSON_KEYS.has(lower)) return '<redacted-person>';
    if (typeof input === 'string') return text(input);
    if (Array.isArray(input)) return input.map((item) => value(item, key));
    if (input && typeof input === 'object') {
      return Object.fromEntries(Object.entries(input).map(([childKey, child]) => [childKey, value(child, childKey)]));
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
  return { collect, text, value, assertClean, forbiddenStrings, addSecret };
}

export function redactTextPayload(input, redactor) {
  return redactor.text(input);
}
