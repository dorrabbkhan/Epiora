function countsFromFreq(result: unknown): number[][] {
  const tables = (result as { tables?: Array<{ categories?: Array<{ count?: number }> }> })?.tables ?? [];
  return tables.map((t) => (t.categories ?? []).map((c) => Number(c.count ?? 0)));
}

function countsFromTables(result: unknown): number[][] {
  const rxc = (result as { rx_c?: { counts?: number[][] } })?.rx_c;
  if (!rxc?.counts) return [];
  return rxc.counts.map((row) => row.map((n) => Number(n)));
}
function rowLevel(counts: number[]): boolean {
  const nonEmpty = counts.filter((n) => n > 0);
  return nonEmpty.length >= 10 && nonEmpty.filter((n) => n === 1).length / nonEmpty.length > 0.8;
}

export function isRowLevelResult(procedure: string, result: unknown): boolean {
  const groups = procedure === 'freq' ? countsFromFreq(result) : procedure === 'tables' ? countsFromTables(result) : [];
  return groups.some(rowLevel);
}

export function isListRowLevel(command: string): boolean {
  return /^\s*LIST\b/i.test(command);
}
