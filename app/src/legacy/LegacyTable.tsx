// Keyboard-focusable horizontal scroll wrapper for wide legacy tables.
// The table keeps its visible caption/accessibility name; the region is
// the scrollable control keyboard users can move horizontally.
import type { ReactNode } from 'react';
import { Table } from '../ui/components';
import styles from './legacy.module.css';

export function LegacyTable({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.tableWrap} role="region" aria-label={label} tabIndex={0}>
      <Table caption={label} aria-label={label}>
        {children}
      </Table>
    </div>
  );
}
