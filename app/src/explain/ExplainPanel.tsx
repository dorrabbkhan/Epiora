// The explain dialog (v1.0 plan Task 16, spec §6): one reusable
// panel for calculator and Analysis result rows. Words first — the
// template's plain-language sentence — then "Show the maths"
// reveals the formula rendered as MathML with the run's own trace
// values substituted; the inputs and the result render as a table.
// Method-kind traces have no closed form, so they show the method
// words and the inputs/result table only. Every displayed number
// comes from the engine's trace; nothing is recomputed for
// display. An assumption note (v1.0 plan Task 23, spec §6.1) naming
// the selected statistic shows its rule and the engine-computed
// values that fired it. All explain text is pending adviser review.

import { useState } from 'react';
import type { Estimate } from '@engine-types/Estimate';
import type { Explanation } from '@engine-types/Explanation';
import type { ExplainStep } from '@engine-types/ExplainStep';
import type { Note } from '@engine-types/Note';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  Button,
  Dialog,
  Disclosure,
  DisclosurePanel,
  Heading,
  ListBox,
  ListBoxItem,
  Modal,
  ModalOverlay,
  Popover,
  Select,
  SelectValue,
} from '../ui/components';
import { RpcError } from '../worker/errors';
import { t } from '../ui/strings';
import { et, templateFor, type ExplainStat } from './index';
import { NOTE_TEXT, noteValueLabel } from './notes';
import { formatNumber } from '../ui/format';
import styles from './ExplainPanel.module.css';

export type { ExplainStat };

/** Builds the `Record<string, string>` the template's `mathml`
 *  consumes: every trace value formatted by the one number helper,
 *  plus `result` for the final step result. */
function formattedValues(step: ExplainStep): Record<string, string> {
  const v: Record<string, string> = {};
  for (const [k, n] of Object.entries(step.values)) {
    v[k] = formatNumber(n);
  }
  v.result = typeof step.result === 'number' ? formatNumber(step.result) : '—';
  return v;
}

const COEFFICIENT_VALIDATION_PREFIXES = [
  'regress.coef',
  'regress.se',
  'regress.t',
  'regress.p',
  'regress.ci_lower',
  'regress.ci_upper',
  'logistic.coef',
  'logistic.or',
  'logistic.or_ci_lower',
  'logistic.or_ci_upper',
  'logistic.se',
  'logistic.z',
  'logistic.p',
];

function validationHash(statistic: string): string {
  const registryPath = statistic.replace(/\[\d+\]/g, '[]');
  for (const prefix of COEFFICIENT_VALIDATION_PREFIXES) {
    if (
      registryPath.startsWith(`${prefix}.`) &&
      registryPath.length > prefix.length + 1
    ) {
      return `${prefix}.<term>`;
    }
  }
  return registryPath;
}

function EstimateCell({ value }: { value: Estimate }) {
  if (typeof value === 'number') return <>{formatNumber(value)}</>;
  return <>{'—'}</>;
}

function StepView({ step, closed }: { step: ExplainStep; closed: boolean }) {
  const tpl = templateFor(step.formula);
  const mathml =
    closed && tpl !== undefined ? tpl.mathml(formattedValues(step)) : '';
  const entries = Object.entries(step.values);
  return (
    <section aria-label={et.howComputed} className={styles.step}>
      <p className={styles.words}>{tpl !== undefined ? tpl.words : step.formula}</p>
      {mathml !== '' && (
        <Disclosure className={styles.maths ?? ''}>
          <Heading level={3}>
            <Button slot="trigger">{et.showMaths}</Button>
          </Heading>
          <DisclosurePanel>
            <div
              className={styles.mathml}
              // The string comes from our own MathML builders, not
              // user or engine text — numbers only, no markup input.
              dangerouslySetInnerHTML={{ __html: mathml }}
            />
          </DisclosurePanel>
        </Disclosure>
      )}
      <table className={styles.inputs}>
        <caption>{et.inputs}</caption>
        <thead>
          <tr>
            <th scope="col">{et.inputCol}</th>
            <th scope="col">{et.valueCol}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([k, n]) => (
            <tr key={k}>
              <th scope="row">
                <code>{k}</code>
              </th>
              <td>{formatNumber(n)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">{et.resultCol}</th>
            <td>
              <EstimateCell value={step.result} />
            </td>
          </tr>
        </tbody>
      </table>
      {tpl !== undefined && (
        <p className={styles.source}>
          {et.source}: {tpl.source}
        </p>
      )}
    </section>
  );
}

/** The note block for one selected statistic: the rule in words,
 *  the engine-computed values that fired it and the literature
 *  source — all pending adviser review like the rest of explain. */
function NoteView({ note }: { note: Note }) {
  const text = NOTE_TEXT[note.code];
  if (text === undefined) return null;
  return (
    <section aria-label={et.note} className={styles.step}>
      <p className={styles.words}>{text.rule}</p>
      <table className={styles.inputs}>
        <caption>{et.noteValues}</caption>
        <tbody>
          {Object.entries(note.values).map(([key, value]) => (
            <tr key={key}>
              <th scope="row">{noteValueLabel(key)}</th>
              <td>{formatNumber(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.source}>
        {et.source}: {text.source}
      </p>
    </section>
  );
}

export function ExplainPanel({
  title,
  stats,
  fetchTrace,
  keyParts,
  notes,
  onClose,
}: {
  /** The row label — the dialog's accessible name. */
  title: string;
  /** The statistic leaves this row covers; ≥ 1. */
  stats: ExplainStat[];
  /** Fetches the engine trace for one concrete statistic path. */
  fetchTrace: (statistic: string) => Promise<Explanation>;
  /** Identifies the trace source (run id, or calculator id + inputs)
   *  so two rows with the same statistic path never share a cached
   *  trace. */
  keyParts: readonly unknown[];
  /** The run's assumption notes; those naming the selected statistic
   *  show their rule and trigger values. */
  notes?: Note[] | undefined;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<string>(stats[0]?.path ?? '');
  const query = useQuery({
    queryKey: ['explain', ...keyParts, selected],
    queryFn: () => fetchTrace(selected),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    enabled: selected !== '',
  });
  const data = query.data;
  const closed = data?.kind === 'closed_form';
  return (
    <ModalOverlay
      isOpen
      onOpenChange={(open) => !open && onClose()}
      isDismissable
    >
      <Modal>
        <Dialog className={styles.dialog ?? ''}>
          <Heading slot="title">{et.explainTitle(title)}</Heading>
          <p className={styles.hint}>{et.pendingReview}</p>
          {stats.length > 1 && (
            <Select
              selectedKey={selected}
              onSelectionChange={(key) => setSelected(String(key))}
              aria-label={et.statistic}
              className={styles.picker ?? ''}
            >
              <Button>
                <SelectValue />
              </Button>
              <Popover>
                <ListBox items={stats.map((s) => ({ id: s.path, label: s.label }))}>
                  {(item) => <ListBoxItem id={item.id}>{item.label}</ListBoxItem>}
                </ListBox>
              </Popover>
            </Select>
          )}
          {(notes ?? [])
            .filter((note) => note.statistics.includes(selected))
            .map((note, i) => (
              <NoteView key={i} note={note} />
            ))}
          {query.isPending && <p>{et.loading}</p>}
          {query.isError && (
            <p className={styles.error} role="alert">
              {query.error instanceof RpcError
                ? query.error.userMessage
                : et.error}
            </p>
          )}
          {data !== undefined &&
            data.steps.map((step, i) => (
              <StepView key={i} step={step} closed={closed} />
            ))}
          {selected !== '' && (
            <p className={styles.source}>
              {/* v1.0 Task 24, spec §7.4: the selected statistic's
                  `/validation#<id>` anchor. `path` is concrete
                  (`freq.categories[0].percent`); the registry id it
                  anchors to uses `[]` for array positions and `<term>`
                  for regression coefficient-family terms. */}
              <Link
                to="/validation"
                hash={validationHash(selected)}
              >
                {t.validation.explainLink}
              </Link>
            </p>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
