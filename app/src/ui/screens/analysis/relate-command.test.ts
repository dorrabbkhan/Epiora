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
    ).toEqual({
      relate: { dataset: { name: 'Child', join: 'matching' }, keys: [['P', 'C']] },
    });
    expect(
      relateCommand({ dataset: 'Child', destinationKey: '', sourceKey: '', joinMode: 'matching' }),
    ).toEqual({
      relate: { dataset: { name: 'Child', join: 'matching' }, keys: [] },
    });
  });

  it('uses the all-rows join mode only when chosen', () => {
    expect(
      relateCommand({ dataset: 'Child', destinationKey: 'P', sourceKey: 'C', joinMode: 'all' }),
    ).toEqual({
      relate: { dataset: { name: 'Child', join: 'all' }, keys: [['P', 'C']] },
    });
    expect(
      relateCommand({ dataset: 'Child', destinationKey: '', sourceKey: '', joinMode: 'all' }),
    ).toEqual({
      relate: { dataset: { name: 'Child', join: 'all' }, keys: [] },
    });
  });
});
