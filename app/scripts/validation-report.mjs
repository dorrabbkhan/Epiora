#!/usr/bin/env node
// app/scripts/validation-report.mjs <run-url> [v0.3|v1.0|v1.1|v1.2] —
// dispatcher for the validation reports. The versioned renderers live in
// validation-report-v0.3.mjs, validation-report-v1.mjs,
// validation-report-v1.1.mjs and validation-report-v1.2.mjs so each
// report remains a single-purpose file under the repository size bound.
// `collect*` modules are the only parts that talk to GitHub; the pure
// `buildReport*` functions are re-exported here for the node:test suites.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, collectV1 } from './collect-validation-run.mjs';
import { buildReport } from './validation-report-v0.3.mjs';
import { buildReportV1 } from './validation-report-v1.mjs';
import { buildReportV11, renderV11 } from './validation-report-v1.1.mjs';
import { buildReportV12, renderV12 } from './validation-report-v1.2.mjs';

export { buildReport, buildReportV1, buildReportV11, buildReportV12 };
export {
  cell,
  clean,
  fmt,
  parseAttemptFacts,
  parseAxe,
  parseBudget,
  parseConformance,
  parseGates,
  parseSmoke,
  parseSummary,
  parseWasmLimit,
} from './validation-report-shared.mjs';

const invoked = process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const url = process.argv[2];
  const version = process.argv[3] ?? 'v0.3';
  if (url === undefined || !['v0.3', 'v1.0', 'v1.1', 'v1.2'].includes(version)) {
    console.error('usage: validation-report.mjs <run-url> [v0.3|v1.0|v1.1|v1.2]');
    process.exit(2);
  }
  if (version === 'v1.2') {
    const rendered = renderV12(url, process.env);
    process.stdout.write(rendered.markdown);
    if (rendered.errors.length > 0) {
      console.error(`v1.2 validation input failed:\n- ${rendered.errors.join('\n- ')}`);
      process.exitCode = 1;
    }
  } else {
    process.stdout.write(version === 'v1.1' ? renderV11(url, process.env)
      : version === 'v1.0' ? buildReportV1(collectV1(url)) : buildReport(collect(url)));
  }
}
