// Minimal curl wrapper. curl is used rather than Node fetch so the recorder
// honours the operator's HTTPS proxy configuration on locked-down networks.

import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

function quote(value) {
  return `"${String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')}"`;
}

export function curlRequest({
  url,
  method = 'GET',
  headers = {},
  body = null,
  contentType = null,
  pinnedPubkey = null,
  caCert = null,
  insecure = false,
  timeout = 120,
}) {
  if (insecure && !pinnedPubkey && !caCert) throw new Error('curl insecure mode requires a host-specific pin or CA certificate');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'epiora-bridge-curl-'));
  const output = path.join(temp, 'body');
  try {
    const lines = [
      `url = ${quote(url)}`,
      `output = ${quote(output)}`,
      `write-out = ${quote('status=%{http_code}\ncontent_type=%{content_type}\neffective_url=%{url_effective}')}`,
      'silent', 'show-error', 'location', `max-time = ${quote(timeout)}`,
    ];
    if (method !== 'GET') lines.push(`request = ${quote(method)}`);
    const allHeaders = { ...headers };
    if (contentType) allHeaders['Content-Type'] = contentType;
    for (const [name, value] of Object.entries(allHeaders)) lines.push(`header = ${quote(`${name}: ${value}`)}`);
    if (body !== null && body !== undefined) {
      const bodyFile = path.join(temp, 'request-body');
      fs.writeFileSync(bodyFile, body);
      lines.push(`data-binary = ${quote(`@${bodyFile}`)}`);
    }
    if (insecure) lines.push('insecure');
    if (pinnedPubkey) lines.push(`pinnedpubkey = ${quote(pinnedPubkey)}`);
    if (caCert) lines.push(`cacert = ${quote(caCert)}`);
    let stdout;
    try {
      stdout = execFileSync('curl', ['-K', '-'], {
        input: `${lines.join('\n')}\n`,
        encoding: 'utf8',
        timeout: (timeout + 10) * 1000,
        maxBuffer: 4 * 1024 * 1024,
      });
    } catch (error) {
      const detail = String(error.stderr || error.message || 'curl failed');
      throw new Error(`curl ${method} ${url} failed: ${detail}`);
    }
    const values = Object.fromEntries(stdout.trimEnd().split('\n').map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index), line.slice(index + 1)];
    }));
    return {
      status: Number(values.status),
      contentType: values.content_type || '',
      effectiveUrl: values.effective_url || url,
      body: fs.readFileSync(output),
    };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
