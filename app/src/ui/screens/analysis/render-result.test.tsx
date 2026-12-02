// Result rendering unit tests (v0.3 plan Task 12): semantic tables
// (caption + scoped headers), the "—" + hidden reason for undefined
// estimates, and the fixed `formatNumber` significant-digit rule.
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it } from 'vitest';
import type { Ci } from '@engine-types/Ci';
import type { Estimate } from '@engine-types/Estimate';
import type { FreqResult } from '@engine-types/FreqResult';
import type { GroupStats } from '@engine-types/GroupStats';
import type { MeansResult } from '@engine-types/MeansResult';
import type { TablesResult } from '@engine-types/TablesResult';
import type { TwoByTwoStats } from '@engine-types/TwoByTwoStats';
import { formatNumber } from '../../format';
import { renderFreq, renderMeans, renderTables } from './render-result';

const num = (x: number): Estimate => x;
const ci = (lower: number, upper: number): Ci => ({ lower, upper });

const OSWEGO_2X2: TablesResult = {
  two_by_two: {
    labels: { exposure: ['1', '0'], outcome: ['1', '0'] },
    crude: {
      risk: {
        exposed: num(0.7962962962962963),
        unexposed: num(0.14285714285714285),
        difference: num(0.6534391534391535),
        difference_ci_95_wald: ci(0.469215414740773, 0.837662892137534),
      },
      risk_ratio: {
        estimate: num(5.574074074074074),
        ci_95_wald: ci(1.938339835538607, 16.029336658930724),
        small_sample: {
          estimate: num(4.37962962962963),
          lower: num(1.5229812993517629),
          upper: num(12.594478803445574),
        },
      },
      odds_ratio: {
        estimate: num(23.454545454545453),
        cmle: num(22.149035514258824),
        ci_95_wald: ci(4.936758493025653, 111.40555555555556),
        ci_95_fisher_exact: ci(4.6, 137.0),
        ci_95_midp_exact: ci(5.0, 120.0),
      },
      chi_square: {
        df: num(1),
        uncorrected: { statistic: num(25.0), p_value: num(0.00000057) },
        yates: { statistic: num(22.0), p_value: num(0.0000027) },
        mantel_haenszel: { statistic: num(24.9), p_value: num(0.00000059) },
      },
      fisher_exact: {
        p_lower: num(1),
        p_upper: num(0.0000012),
        p_two_sided: num(0.00000095),
      },
      midp_exact: { p_two_sided: num(0.0000008) },
    },
    stratified: null,
  },
};

const FREQ_ILL: FreqResult = {
  tables: [
    {
      variable: 'ILL',
      stratum: null,
      labels: ['0', '1'],
      ci_method: 'clopper_pearson',
      total: 75,
      missing: 0,
      categories: [
        {
          count: 29,
          percent: num(38.666666666666664),
          cumulative_percent: num(38.666666666666664),
          ci_95_clopper_pearson: ci(27.7, 50.6),
          ci_95_wilson: ci(28.4, 49.9),
        },
        {
          count: 46,
          percent: num(61.333333333333336),
          cumulative_percent: num(100),
          ci_95_clopper_pearson: ci(49.4, 72.3),
          ci_95_wilson: ci(50.1, 71.6),
        },
      ],
    },
  ],
  exclusions: { ILL: 0 },
};

// fixtures/means/means_oswego_age_sex.json — AGE by SEX.
const OVERALL: GroupStats = {
  label: '(all)',
  observations: 75,
  total: num(2761),
  mean: num(36.81333333333333),
  variance: num(460.1809009009009),
  std_dev: num(21.451827448982076),
  min: num(3),
  p25: num(16),
  median: num(36),
  p75: num(58),
  max: num(77),
  mode: num(11),
};

const MEANS_AGE_SEX: MeansResult = {
  variable: 'AGE',
  group_by: 'SEX',
  groups: [
    {
      label: 'Female',
      observations: 44,
      total: num(1619),
      mean: num(36.79545454545455),
      variance: num(385.93393234672305),
      std_dev: num(19.645201254930505),
      min: num(8),
      p25: num(16.5),
      median: num(35.5),
      p75: num(53.5),
      max: num(72),
      mode: num(35),
    },
    {
      label: 'Male',
      observations: 31,
      total: num(1142),
      mean: num(36.83870967741935),
      variance: num(581.9397849462366),
      std_dev: num(24.123428134206726),
      min: num(3),
      p25: num(15),
      median: num(36),
      p75: num(62),
      max: num(77),
      mode: num(17),
    },
  ],
  overall: OVERALL,
  t_test: {
    pooled: {
      t: num(-0.008540743654635592),
      df: num(73),
      p_value: num(0.9932088529737979),
      diff: num(-0.04325513196480557),
      diff_ci_95: ci(-10.13691408858901, 10.0504038246594),
    },
    welch: {
      t: num(-0.008241917457091378),
      df: num(56.04735430648786),
      p_value: num(0.9934532426594315),
      diff: num(-0.04325513196480557),
      diff_ci_95: ci(-10.556442937780664, 10.469932673851053),
    },
  },
  anova: {
    ss_between: num(0.03402737047897738),
    df_between: num(1),
    ms_between: num(0.03402737047897738),
    ss_within: num(34053.352639296194),
    df_within: num(73),
    ms_within: num(466.48428273008483),
    f: num(7.294430217419812e-5),
    p_value: num(0.9932088529737979),
    ss_total: num(34053.38666666667),
    df_total: num(74),
  },
  bartlett: {
    statistic: num(1.4953414830009246),
    df: num(1),
    p_value: num(0.2213895445032587),
  },
  kruskal_wallis: {
    h: num(0.00046346953961963645),
    df: num(1),
    p_value: num(0.9828241944901128),
  },
  exclusions: {},
};

// fixtures/means/means_oswego_age.json — an ungrouped run returns no
// test blocks at all.
const MEANS_AGE: MeansResult = {
  variable: 'AGE',
  group_by: null,
  groups: [OVERALL],
  overall: OVERALL,
  t_test: null,
  anova: null,
  bartlett: null,
  kruskal_wallis: null,
  exclusions: {},
};

const oswego2x2 = (() => {
  if (!('two_by_two' in OSWEGO_2X2)) throw new Error('fixture');
  return OSWEGO_2X2.two_by_two;
})();

function twoByTwoWith(over: Partial<TwoByTwoStats>): TablesResult {
  return {
    two_by_two: { ...oswego2x2, crude: { ...oswego2x2.crude, ...over } },
  };
}

describe('renderTables', () => {
  it('tables_2x2_has_caption_and_scoped_headers', () => {
    const { container } = render(<>{renderTables(OSWEGO_2X2)}</>);
    const tables = container.querySelectorAll('table');
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) {
      expect(table.querySelector('caption')).not.toBeNull();
      expect(table.querySelectorAll('th[scope="col"]').length).toBeGreaterThan(0);
    }
    // The statistics table marks each row's statistic name as a row header.
    const statsTable = screen.getByRole('table', { name: /statistics/i });
    expect(
      statsTable.querySelectorAll('th[scope="row"]').length,
    ).toBeGreaterThan(0);
    // The odds ratio is rendered through formatNumber (4 significant digits).
    expect(screen.getByRole('cell', { name: '23.45' })).toBeInTheDocument();
    // Six p-values below 0.0001 take the open bound; the p column is
    // the only cell routed through the 'p' kind.
    expect(
      screen.getAllByRole('cell', { name: '< 0.0001' }).length,
    ).toBe(6);
  });

  it('undefined_estimate_renders_dash_with_reason', () => {
    const result = twoByTwoWith({
      risk_ratio: {
        ...oswego2x2.crude.risk_ratio,
        estimate: { undefined: 'zero_cell' },
      },
    });
    const { container } = render(<>{renderTables(result)}</>);
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(container.textContent).toContain('a table cell is zero');
  });
});

describe('renderFreq', () => {
  it('freq_table_has_caption_and_counts', () => {
    const { container } = render(<>{renderFreq(FREQ_ILL)}</>);
    const table = screen.getByRole('table', { name: /ILL/ });
    expect(table.querySelector('caption')).not.toBeNull();
    expect(table.querySelectorAll('th[scope="row"]').length).toBe(2);
    expect(screen.getByRole('cell', { name: '29' })).toBeInTheDocument();
    expect(container.textContent).toContain('61.33');
  });

  it('freq_all_zero_exclusions_render_no_line', () => {
    const { container } = render(<>{renderFreq(FREQ_ILL)}</>);
    expect(container.textContent).not.toContain('Excluded records');
  });

  it('freq_exclusions_list_only_variables_with_nonzero_counts', () => {
    const result: FreqResult = {
      ...FREQ_ILL,
      exclusions: { AgeGroup: 0, ILL: 3, Other: 0 },
    };
    const { container } = render(<>{renderFreq(result)}</>);
    expect(container.textContent).toContain('Excluded records: ILL: 3');
    expect(container.textContent).not.toContain('AgeGroup: 0');
    expect(container.textContent).not.toContain('Other: 0');
  });

  it('freq_renders_both_ci_methods', () => {
    const { container } = render(<>{renderFreq(FREQ_ILL)}</>);
    // Both intervals v0.2 returns appear under their own labelled,
    // scoped column headers; the `ci_method` one comes first.
    const table = container.querySelector('table') as HTMLElement;
    const headers = within(table).getAllByRole('columnheader');
    const names = headers.map((h) => h.textContent);
    expect(names).toContain('Clopper–Pearson 95% CI');
    expect(names).toContain('Wilson 95% CI');
    expect(names.indexOf('Clopper–Pearson 95% CI')).toBeLessThan(
      names.indexOf('Wilson 95% CI'),
    );
    for (const h of headers) {
      expect(h).toHaveAttribute('scope', 'col');
    }
    // Row 0 (label '0'): Clopper–Pearson 27.70–50.60, Wilson 28.40–49.90.
    expect(
      within(table).getByRole('cell', { name: '27.70 – 50.60' }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole('cell', { name: '28.40 – 49.90' }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole('cell', { name: '49.40 – 72.30' }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole('cell', { name: '50.10 – 71.60' }),
    ).toBeInTheDocument();
  });
});

describe('renderMeans', () => {
  it('means_descriptives_table_has_caption_and_scoped_headers', () => {
    const { container } = render(<>{renderMeans(MEANS_AGE_SEX)}</>);
    const table = within(container).getByRole('table', {
      name: /descriptives/i,
    });
    expect(table.querySelector('caption')).not.toBeNull();
    // Every statistic is a scoped column header; each group (then the
    // overall row) is a scoped row header.
    expect(table.querySelectorAll('th[scope="col"]').length).toBeGreaterThan(0);
    expect(table.querySelectorAll('tbody th[scope="row"]').length).toBe(3);
    // Statistics route through formatNumber (4 significant digits).
    expect(
      within(table).getByRole('cell', { name: '36.80' }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole('cell', { name: '36.84' }),
    ).toBeInTheDocument();
  });

  it('means_all_zero_exclusions_render_no_line', () => {
    const result: MeansResult = { ...MEANS_AGE, exclusions: { AGE: 0 } };
    const { container } = render(<>{renderMeans(result)}</>);
    expect(container.textContent).not.toContain('Excluded records');
  });

  it('means_exclusions_list_only_variables_with_nonzero_counts', () => {
    const result: MeansResult = {
      ...MEANS_AGE_SEX,
      exclusions: { AGE: 0, SEX: 2, Unused: 0 },
    };
    const { container } = render(<>{renderMeans(result)}</>);
    expect(container.textContent).toContain('Excluded records: SEX: 2');
    expect(container.textContent).not.toContain('AGE: 0');
    expect(container.textContent).not.toContain('Unused: 0');
  });

  it('means_tests_only_when_grouped', () => {
    const ungrouped = render(<>{renderMeans(MEANS_AGE)}</>);
    // Ungrouped: only the descriptives table, no test tables.
    expect(ungrouped.container.querySelectorAll('table')).toHaveLength(1);
    ungrouped.unmount();

    const grouped = render(<>{renderMeans(MEANS_AGE_SEX)}</>);
    // Grouped: descriptives plus every test block the engine returned.
    expect(
      grouped.container.querySelectorAll('table').length,
    ).toBeGreaterThan(1);
    expect(
      within(grouped.container).getByRole('table', { name: /ANOVA/i }),
    ).toBeInTheDocument();
    expect(
      within(grouped.container).getByRole('table', { name: /Bartlett/i }),
    ).toBeInTheDocument();
    expect(
      within(grouped.container).getByRole('table', { name: /Kruskal/i }),
    ).toBeInTheDocument();
  });
});

describe('formatNumber', () => {
  it('small_p_value_formatting', () => {
    // Only p-values take the open bound; a tiny estimate keeps digits.
    expect(formatNumber(0.00004, 'p')).toBe('< 0.0001');
    expect(formatNumber(0.00004)).toBe('0.00004000');
    expect(formatNumber(-0.00004)).toBe('-0.00004000');
    expect(formatNumber(0.0001, 'p')).toBe('0.0001000');
    // An upper tail underflows to exactly 0; p = 0 is impossible,
    // so 0 (and -0) take the open bound while an estimate of 0 does not.
    expect(formatNumber(0, 'p')).toBe('< 0.0001');
    expect(formatNumber(-0, 'p')).toBe('< 0.0001');
    // Exactly 4 significant digits, trailing zeros kept.
    expect(formatNumber(2.5)).toBe('2.500');
    expect(formatNumber(1)).toBe('1.000');
    expect(formatNumber(100)).toBe('100.0');
    expect(formatNumber(0.7962962962962963)).toBe('0.7963');
    expect(formatNumber(23.454545454545453)).toBe('23.45');
    expect(formatNumber(0.00003)).toBe('0.00003000');
    expect(formatNumber(0)).toBe('0.000');
    expect(formatNumber(-0.5)).toBe('-0.5000');
    // Never exponent notation, however large or small the magnitude.
    expect(formatNumber(12345.6)).toBe('12350');
    expect(formatNumber(1e21)).toBe('1000000000000000000000');
    expect(formatNumber(0.0000003)).toBe('0.0000003000');
    // Non-finite input renders like an undefined estimate.
    expect(formatNumber(Number.NaN)).toBe('—');
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe('—');
  });
});
