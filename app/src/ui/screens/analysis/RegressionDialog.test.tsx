import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProcedureSource } from './procedure-source';
import { RegressionDialog } from './RegressionDialog';

afterEach(cleanup);

const source: ProcedureSource = {
  columns: [
    { name: 'W', type: 'real', missing: 0 },
    { name: 'X', type: 'real', missing: 0 },
  ],
  readPage: vi.fn(),
  cacheKey: 'test',
};

async function pick(
  user: ReturnType<typeof userEvent.setup>,
  label: RegExp,
  option: string,
): Promise<void> {
  await user.click(screen.getByRole('button', { name: label }));
  await user.click(await screen.findByRole('option', { name: option }));
}

describe('RegressionDialog', () => {
  it('weight_equal_to_the_new_dependent_is_cleared_from_the_command', async () => {
    const user = userEvent.setup();
    const run = vi.fn().mockResolvedValue(undefined);
    render(
      <RegressionDialog
        open
        onOpenChange={() => {}}
        procedure="regress"
        source={source}
        run={run}
      />,
    );

    await pick(user, /Weight variable/, 'W');
    await pick(user, /Dependent variable/, 'W');
    await user.click(screen.getByRole('checkbox', { name: 'X' }));

    expect(screen.getByText('REGRESS W = X PVALUE=0.95')).toBeInTheDocument();
    const weightSelect = screen.getByRole('button', { name: /Weight variable/ });
    expect(weightSelect).toHaveTextContent('None');

    await user.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('REGRESS W = X PVALUE=0.95'),
    );
    expect(vi.mocked(run).mock.calls[0]?.[0]).not.toContain('WEIGHTVAR=');
  });
});
