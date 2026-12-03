// The MEANS dialog (v1.0 plan Task 15, spec §4.2/§7.3): one numeric
// analysis variable (Integer, Real or Date — the engine's contract),
// an optional cross-tabulation variable, and missing handling; the
// run appends a result card, an engine failure shows inline with a
// retry.
import { useEffect, useState } from 'react';
import type { MeansOptions } from '@engine-types/MeansOptions';
import {
  Button,
  Checkbox,
  Dialog,
  Heading,
  Label,
  ListBox,
  ListBoxItem,
  Modal,
  ModalOverlay,
  Popover,
  Select,
  SelectValue,
} from '../../components';
import type { GridPage } from '../../../worker/api';
import { RpcError } from '../../../worker/errors';
import { t } from '../../strings';
import styles from './analysis.module.css';
import type { ProcedureSource } from './procedure-source';

const NUMERIC = new Set(['integer', 'real', 'date']);

export function MeansDialog({
  open,
  onOpenChange,
  source,
  run,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: ProcedureSource;
  run: (options: MeansOptions) => Promise<void>;
}) {
  const [variable, setVariable] = useState<string | null>(null);
  const [groupBy, setGroupBy] = useState<string>('none');
  const [includeMissing, setIncludeMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ detail: string; message: string } | null>(
    null,
  );

  const cols = source.columns ?? [];
  const numeric: GridPage['columns'] = cols.filter((c) => NUMERIC.has(c.type));
  const validVariable =
    variable !== null && numeric.some((c) => c.name === variable) ? variable : null;
  const validGroupBy =
    groupBy !== 'none' && !cols.some((c) => c.name === groupBy) ? 'none' : groupBy;
  const groupItems = [
    { id: 'none', label: t.analysis.noGroup },
    ...cols.map((c) => ({ id: c.name, label: c.name })),
  ];

  useEffect(() => {
    const allNames = new Set((source.columns ?? []).map((c) => c.name));
    const numericNames = new Set(
      (source.columns ?? []).filter((c) => NUMERIC.has(c.type)).map((c) => c.name),
    );
    setVariable((current) =>
      current !== null && !numericNames.has(current) ? null : current,
    );
    setGroupBy((current) =>
      current !== 'none' && !allNames.has(current) ? 'none' : current,
    );
  }, [source.columns]);

  const submit = async () => {
    if (validVariable === null) return;
    setBusy(true);
    setError(null);
    try {
      await run({
        variable: validVariable,
        group_by: validGroupBy === 'none' ? null : validGroupBy,
        include_missing: includeMissing,
      });
      onOpenChange(false);
    } catch (e) {
      setError(
        e instanceof RpcError
          ? { detail: e.detail, message: e.message }
          : { detail: 'internal_error', message: String(e) },
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalOverlay isOpen={open} onOpenChange={onOpenChange} isDismissable>
      <Modal>
        <Dialog>
          <Heading slot="title">{t.analysis.means}</Heading>
          {/* RAC Dialog strips `aria-busy`; the marker rides on the
              form instead. */}
          <div className={styles.form} aria-busy={busy}>
            <Select
              selectedKey={validVariable}
              onSelectionChange={(key) => setVariable(String(key))}
              aria-label={t.analysis.variable}
              isDisabled={busy}
            >
              <Label>{t.analysis.variable}</Label>
              <Button>
                <SelectValue />
              </Button>
              <Popover>
                <ListBox items={numeric.map((c) => ({ id: c.name, label: c.name }))}>
                  {(item) => (
                    <ListBoxItem id={item.id}>{item.label}</ListBoxItem>
                  )}
                </ListBox>
              </Popover>
            </Select>
            <Select
              selectedKey={validGroupBy}
              onSelectionChange={(key) => setGroupBy(String(key))}
              aria-label={t.analysis.groupBy}
              isDisabled={busy}
            >
              <Label>{t.analysis.groupBy}</Label>
              <Button>
                <SelectValue />
              </Button>
              <Popover>
                <ListBox items={groupItems}>
                  {(item) => (
                    <ListBoxItem id={item.id}>{item.label}</ListBoxItem>
                  )}
                </ListBox>
              </Popover>
            </Select>
            <Checkbox
              isSelected={includeMissing}
              isDisabled={busy}
              onChange={setIncludeMissing}
            >
              {t.analysis.includeMissing}
            </Checkbox>
            {error !== null && (
              <div role="alert">
                <p className={styles.error}>
                  {(t.errors as Record<string, string>)[error.detail] ??
                    t.errors.internal_error}
                </p>
                <p>{error.message}</p>
                <Button onPress={() => void submit()} isDisabled={busy}>
                  {t.analysis.retry}
                </Button>
              </div>
            )}
            <div className={styles.actions}>
              <Button
                onPress={() => void submit()}
                isDisabled={busy || validVariable === null}
              >
                {t.analysis.run}
              </Button>
              <Button slot="close">{t.common.cancel}</Button>
            </div>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
