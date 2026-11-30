// The working-view bar (v1.1 spec §7.2): source version, recipe-step
// count, materialized row count, undo-from-the-end, WRITE, CANCEL READ
// and the canonical recipe itself.
import { Button } from '../../components';
import type { SessionState } from '../../../worker/api';
import { pt } from '../../program-strings';
import styles from '../program/program.module.css';

export function WorkingViewBar({
  state,
  rowCount,
  busy,
  onUndo,
  onWrite,
  onClose,
}: {
  state: SessionState;
  rowCount: number | null;
  busy: boolean;
  onUndo: () => void;
  onWrite: () => void;
  onClose: () => void;
}) {
  const steps = state.steps.length;
  const source = `${state.source.name} v${state.source.version}`;
  return (
    <section className={styles.bar} aria-label={pt.workingView.title}>
      <div className={styles.barHeader}>
        <span className={styles.summary}>
          {source} · {steps} {steps === 1 ? pt.workingView.recipeStep : pt.workingView.recipeSteps}
          {rowCount !== null ? ` · ${rowCount} ${pt.workingView.rows}` : ''}
        </span>
      </div>
      <div className={styles.barActions}>
        <Button onPress={onWrite} isDisabled={busy}>
          {pt.workingView.saveVersion}
        </Button>
        <Button onPress={onUndo} isDisabled={busy || steps === 0}>
          {pt.workingView.undo}
        </Button>
        <Button onPress={onClose} isDisabled={busy}>
          {pt.workingView.close}
        </Button>
      </div>
      {steps === 0 ? (
        <p>{pt.workingView.empty}</p>
      ) : (
        <>
          <h3>{pt.workingView.recipe}</h3>
          <ol className={styles.recipe}>
            {state.steps.map((step, index) => (
              <li key={`${index}:${step}`}>{step}</li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
