import { describe, expect, it } from 'vitest';
import { relateCommand } from './relate-command';

describe('relateCommand', () => {
  it('uses the unmarked matching form by default', () => {
    expect(
      relateCommand({
        dataset: 'Child',
        destinationKey: 'P',
        sourceKey: 'C',
        joinMode: 'matching',
      }),
    ).toBe('RELATE Child P::C');
    expect(
      relateCommand({ dataset: 'Child', destinationKey: '', sourceKey: '', joinMode: 'matching' }),
    ).toBe('RELATE Child');
  });

  it('appends ALL only for the all-rows join mode', () => {
    expect(
      relateCommand({ dataset: 'Child', destinationKey: 'P', sourceKey: 'C', joinMode: 'all' }),
    ).toBe('RELATE Child P::C ALL');
    expect(
      relateCommand({ dataset: 'Child', destinationKey: '', sourceKey: '', joinMode: 'all' }),
    ).toBe('RELATE Child ALL');
  });
});
