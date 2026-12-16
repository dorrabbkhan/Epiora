import type { ReactNode } from 'react';
import { Table } from '../ui/components';
import styles from './report.module.css';

export function ReportTable({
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
