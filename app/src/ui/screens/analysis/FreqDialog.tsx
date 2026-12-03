// The FREQ dialog (spec §8.2): one or more variables and the missing
// handling; the run appends a result card, an engine failure shows
// inline with a retry.
import { useEffect, useState } from 'react';
import type { FreqOptions } from '@engine-types/FreqOptions';
import {
  Button,
  Checkbox,
  Dialog,
  Heading,
  Modal,
  ModalOverlay,
} from '../../components';
import { RpcError } from '../../../worker/errors';
import { t } from '../../strings';
import styles from './analysis.module.css';
import type { ProcedureSource } from './procedure-source';

export function FreqDialog({
  open,
  onOpenChange,
  source,
  run,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: ProcedureSource;
  run: (options: FreqOptions) => Promise<void>;
}) {
  const [variables, setVariables] = useState<ReadonlySet<string>>(new Set());
  const [includeMissing, setIncludeMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ detail: string; message: string } | null>(
    null,
  );

  const cols = source.columns ?? [];
  const columnNames = new Set(cols.map((c) => c.name));
  const listedVariables = new Set(
    [...variables].filter((name) => columnNames.has(name)),
  );

  useEffect(() => {
    const names = new Set((source.columns ?? []).map((c) => c.name));
    setVariables((current) => {
      const next = new Set([...current].filter((name) => names.has(name)));
      return next.size === current.size ? current : next;
    });
  }, [source.columns]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await run({
        variables: [...listedVariables],
        stratify_by: null,
        include_missing: includeMissing,
        ci_method: 'clopper_pearson',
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
          <Heading slot="title">{t.analysis.freq}</Heading>
          {/* RAC Dialog strips `aria-busy`; the marker rides on the
              form instead. */}
          <div className={styles.form} aria-busy={busy}>
            <fieldset className={styles.variables}>
              <legend>{t.analysis.variables}</legend>
              {cols.map((c) => (
                <Checkbox
                  key={c.name}
                  isSelected={listedVariables.has(c.name)}
                  isDisabled={busy}
                  onChange={(selected) => {
                    const next = new Set(listedVariables);
                    if (selected) {
                      next.add(c.name);
                    } else {
                      next.delete(c.name);
                    }
                    setVariables(next);
                  }}
                >
                  {c.name}
                </Checkbox>
              ))}
            </fieldset>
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
                isDisabled={busy || listedVariables.size === 0}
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
