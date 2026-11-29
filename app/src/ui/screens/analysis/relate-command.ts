export interface RelateCommandInput {
  dataset: string;
  destinationKey: string;
  sourceKey: string;
  joinMode: 'matching' | 'all';
}

export function relateCommand(input: RelateCommandInput): string {
  const dataset = input.dataset.trim();
  const destinationKey = input.destinationKey.trim();
  const sourceKey = input.sourceKey.trim();
  const keys = destinationKey === '' || sourceKey === '' ? '' : ` ${destinationKey}::${sourceKey}`;
  const all = input.joinMode === 'all' ? ' ALL' : '';
  return `RELATE ${dataset}${keys}${all}`;
}
