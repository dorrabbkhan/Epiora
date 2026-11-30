// Value-label display for imported legacy datasets (v1.1 Task 16):
// label sets key code → label, while Epi Info code fields may store the
// label text. Labels mode resolves stored codes forward; codes mode
// resolves a stored label backward only when that label is unique.

/** The cell text for `raw` in labels or codes mode. A missing/unmatched
 *  or ambiguous reverse mapping keeps the stored display text rather
 *  than inventing a code. */
export function displayLabeledValue(
  raw: string,
  labels: Record<string, string>,
  showLabels: boolean,
): string {
  if (showLabels) return labels[raw] ?? raw;
  let found: string | undefined;
  for (const [code, label] of Object.entries(labels)) {
    if (label !== raw) continue;
    if (found !== undefined) return raw;
    found = code;
  }
  return found ?? raw;
}
