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
/** Whether any column's label set has at least one entry whose label
 *  differs from its display-formatted code. Only then can the
 *  Codes/Labels toggle change something visible. */
export function hasDifferingLabels(
  columns: readonly { labelSet?: string | undefined }[],
  labelSets: Record<string, Record<string, string>> | undefined,
): boolean {
  if (labelSets === undefined) return false;
  return columns.some((column) => {
    if (column.labelSet === undefined) return false;
    const labels = labelSets[column.labelSet];
    return (
      labels !== undefined &&
      Object.entries(labels).some(([code, label]) => code !== label)
    );
  });
}
