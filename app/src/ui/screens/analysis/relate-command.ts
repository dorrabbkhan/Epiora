export interface RelateCommandInput {
  dataset: string;
  destinationKey: string;
  sourceKey: string;
  joinMode: 'matching' | 'all';
}

/** The exact serde command object `printCommand` consumes for RELATE. */
export function relateCommand(input: RelateCommandInput): Record<string, unknown> {
  const destinationKey = input.destinationKey.trim();
  const sourceKey = input.sourceKey.trim();
  return {
    relate: {
      dataset: { name: input.dataset.trim(), join: input.joinMode },
      keys: destinationKey === '' || sourceKey === '' ? [] : [[destinationKey, sourceKey]],
    },
  };
}
