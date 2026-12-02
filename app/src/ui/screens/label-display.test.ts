// Value-label predicate tests (v1.1 Task 23 owner addition A2): the
// Codes/Labels toggle exists only when switching it can change a
// displayed value.
import { describe, expect, it } from 'vitest';
import { hasDifferingLabels } from './label-display';

const column = (labelSet?: string) => ({ labelSet });

describe('hasDifferingLabels', () => {
  it('identical_only_label_sets_are_not_switchable', () => {
    expect(
      hasDifferingLabels([column('sex'), column('yesno')], {
        sex: { F: 'F', M: 'M' },
        yesno: { '0': '0', '1': '1' },
      }),
    ).toBe(false);
  });

  it('one_differing_label_makes_the_set_switchable', () => {
    expect(
      hasDifferingLabels([column('county')], {
        county: { '1': 'APPLING', '2': '2' },
      }),
    ).toBe(true);
  });

  it('no_label_sets_are_not_switchable', () => {
    expect(hasDifferingLabels([column(), column('missing')], undefined)).toBe(false);
    expect(hasDifferingLabels([column('missing')], {})).toBe(false);
  });
});
