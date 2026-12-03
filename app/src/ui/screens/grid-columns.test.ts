import { describe, expect, it } from 'vitest';
import {
  GRID_COLUMN_MAX,
  GRID_COLUMN_MIN,
  gridColumnLayout,
} from './grid-columns';

describe('gridColumnLayout', () => {
  it('keeps a short header inside the minimum and maximum width', () => {
    const layout = gridColumnLayout(
      [{ name: 'UniqueKey', type: 'integer', missing: 0 }],
      'missing',
    );
    expect(layout.widths).toHaveLength(1);
    expect(layout.widths[0]).toBeGreaterThanOrEqual(GRID_COLUMN_MIN);
    expect(layout.widths[0]).toBeLessThanOrEqual(GRID_COLUMN_MAX);
    expect(layout.contentWidth).toBe(layout.widths[0]);
  });

  it('widens for the type and missing-count line', () => {
    const few = gridColumnLayout(
      [{ name: 'A', type: 'integer', missing: 0 }],
      'missing',
    ).widths[0]!;
    const many = gridColumnLayout(
      [{ name: 'A', type: 'integer', missing: 123456 }],
      'missing',
    ).widths[0]!;
    expect(many).toBeGreaterThan(few);
  });

  it('caps very long names and sums every column width', () => {
    const layout = gridColumnLayout(
      [
        { name: 'A', type: 'text', missing: 0 },
        { name: 'AnExtremelyLongColumnNameThatCannotUsefullyBeShownInFull', type: 'text', missing: 0 },
      ],
      'missing',
    );
    expect(layout.widths[1]).toBe(GRID_COLUMN_MAX);
    expect(layout.contentWidth).toBe(layout.widths[0]! + layout.widths[1]!);
  });
});
