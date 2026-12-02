export function nonzeroExclusions(exclusions: Record<string, number>): [string, number][] {
  return Object.entries(exclusions).filter(([, count]) => count > 0);
}
