// The REGRESS/LOGISTIC dialog (v1.2 plan Task 9, spec §5.1/§7): the
// user picks the dependent variable, main-effect predictors,
// categorical coding, optional interactions and model options; the
// dialog writes canonical command text into the program editor and
// executes it through the working-view session, so dialog and `.pgm`
// runs share one planner/model-wasm path. Engine failures show inline
// with a retry.
import { useEffect, useState } from 'react';
import type { ModelSpec } from '@engine-types/ModelSpec';
import type { Term } from '@engine-types/Term';
import {
  Button,
  Checkbox,
  Dialog,
  Heading,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  Modal,
  ModalOverlay,
  Popover,
  Select,
  SelectValue,
  TextField,
} from '../../components';
import { RpcError } from '../../../worker/errors';
import { pt } from '../../program-strings';
import { t } from '../../strings';
import styles from './analysis.module.css';
import type { ProcedureSource } from './procedure-source';
import { regressionCommandText } from './regression-format';

const NONE = 'none';

function without(set: Set<string>, name: string): Set<string> {
  const next = new Set(set);
  next.delete(name);
  return next;
}

function RegressionSelect({
  label,
  items,
  selected,
  onSelect,
  busy,
}: {
  label: string;
  items: { id: string; label: string }[];
  selected: string | null;
  onSelect: (name: string) => void;
  busy: boolean;
}) {
  return (
    <Select
      selectedKey={selected}
      onSelectionChange={(key) => onSelect(String(key))}
      aria-label={label}
      isDisabled={busy}
    >
      <Label>{label}</Label>
      <Button>
        <SelectValue />
      </Button>
      <Popover>
        <ListBox items={items}>
          {(item) => <ListBoxItem id={item.id}>{item.label}</ListBoxItem>}
        </ListBox>
      </Popover>
    </Select>
  );
}

export function RegressionDialog({
  open,
  onOpenChange,
  procedure,
  source,
  run,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  procedure: 'regress' | 'logistic';
  source: ProcedureSource;
  run: (command: string) => Promise<void>;
}) {
  const [dependent, setDependent] = useState<string | null>(null);
  const [predictors, setPredictors] = useState<Set<string>>(new Set());
  const [categorical, setCategorical] = useState<Set<string>>(new Set());
  const [interactions, setInteractions] = useState<[string, string][]>([]);
  const [firstFactor, setFirstFactor] = useState<string | null>(null);
  const [secondFactor, setSecondFactor] = useState<string | null>(null);
  const [weight, setWeight] = useState<string>(NONE);
  const [intercept, setIntercept] = useState(true);
  const [confidence, setConfidence] = useState('95');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ detail: string; message: string } | null>(
    null,
  );

  const cols = source.columns ?? [];
  const items = cols.map((c) => ({ id: c.name, label: c.name }));
  const validDependent =
    dependent !== null && cols.some((c) => c.name === dependent) ? dependent : null;
  const validWeight =
    weight !== NONE &&
    cols.some((c) => c.name === weight) &&
    weight !== validDependent
      ? weight
      : NONE;
  const factorItems = items.filter((c) => c.id !== validDependent);

  useEffect(() => {
    const names = new Set((source.columns ?? []).map((c) => c.name));
    setDependent((current) =>
      current !== null && !names.has(current) ? null : current,
    );
    setPredictors(
      (current) => new Set([...current].filter((name) => names.has(name))),
    );
    setCategorical(
      (current) => new Set([...current].filter((name) => names.has(name))),
    );
    setInteractions((current) =>
      current.filter(([a, b]) => names.has(a) && names.has(b)),
    );
    setFirstFactor((current) =>
      current !== null && !names.has(current) ? null : current,
    );
    setSecondFactor((current) =>
      current !== null && !names.has(current) ? null : current,
    );
    setWeight((current) =>
      current !== NONE && !names.has(current) ? NONE : current,
    );
  }, [source.columns]);

  const chooseDependent = (name: string) => {
    setDependent(name);
    setPredictors((current) => without(current, name));
    setCategorical((current) => without(current, name));
    setInteractions((current) => current.filter(([a, b]) => a !== name && b !== name));
    setFirstFactor((current) => (current === name ? null : current));
    setSecondFactor((current) => (current === name ? null : current));
    setWeight((current) => (current === name ? NONE : current));
  };

  const togglePredictor = (name: string, selected: boolean) => {
    setPredictors((current) => {
      const next = new Set(current);
      if (selected) next.add(name);
      else next.delete(name);
      return next;
    });
    if (!selected) setCategorical((current) => without(current, name));
  };

  const toggleCategorical = (name: string, selected: boolean) => {
    setCategorical((current) => {
      const next = new Set(current);
      if (selected) next.add(name);
      else next.delete(name);
      return next;
    });
  };

  const factorTerm = (name: string): Term => ({
    Var: categorical.has(name) ? `(${name})` : name,
  });
  const terms: Term[] = [
    ...cols
      .filter((c) => c.name !== validDependent && predictors.has(c.name))
      .map((c) => factorTerm(c.name)),
    ...interactions.map(([a, b]) => ({
      Interaction: [factorTerm(a), factorTerm(b)],
    })),
  ];
  const confidenceNumber = Number(confidence);
  const conf = confidenceNumber > 1 ? confidenceNumber / 100 : confidenceNumber;
  const confidenceValid =
    confidence.trim() !== '' && Number.isFinite(confidenceNumber) && conf > 0 && conf < 1;
  const spec: ModelSpec | null =
    validDependent !== null && terms.length > 0 && confidenceValid
      ? {
          dependent: validDependent,
          terms,
          weight: procedure === 'regress' && validWeight !== NONE ? validWeight : null,
          intercept,
          conf,
        }
      : null;
  const command = spec === null ? '' : regressionCommandText(procedure, spec);

  const addInteraction = () => {
    if (firstFactor === null || secondFactor === null || firstFactor === secondFactor) {
      return;
    }
    const pair: [string, string] = [firstFactor, secondFactor];
    const duplicate = interactions.some(
      ([a, b]) => (a === pair[0] && b === pair[1]) || (a === pair[1] && b === pair[0]),
    );
    if (!duplicate) setInteractions((current) => [...current, pair]);
    setFirstFactor(null);
    setSecondFactor(null);
  };

  const submit = async () => {
    if (spec === null) return;
    setBusy(true);
    setError(null);
    try {
      await run(command);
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
          <Heading slot="title">{procedure.toUpperCase()}</Heading>
          {/* RAC Dialog strips `aria-busy`; the marker rides on the
              form instead. */}
          <div className={styles.form} aria-busy={busy}>
            <RegressionSelect
              label={pt.regression.dependent}
              items={items}
              selected={validDependent}
              onSelect={chooseDependent}
              busy={busy}
            />
            <fieldset className={styles.variables}>
              <legend>{pt.regression.predictors}</legend>
              {cols
                .filter((c) => c.name !== validDependent)
                .map((c) => (
                  <div key={c.name}>
                    <Checkbox
                      isSelected={predictors.has(c.name)}
                      isDisabled={busy}
                      onChange={(selected) => togglePredictor(c.name, selected)}
                    >
                      {c.name}
                    </Checkbox>
                    {predictors.has(c.name) && (
                      <Checkbox
                        isSelected={categorical.has(c.name)}
                        isDisabled={busy}
                        onChange={(selected) => toggleCategorical(c.name, selected)}
                      >
                        {pt.regression.treatAsCategorical(c.name)}
                      </Checkbox>
                    )}
                  </div>
                ))}
            </fieldset>
            <fieldset className={styles.variables}>
              <legend>{pt.regression.interactions}</legend>
              {interactions.length > 0 && (
                <ul>
                  {interactions.map(([a, b], index) => (
                    <li key={`${a}:${b}:${index}`}>
                      {a} × {b}{' '}
                      <Button
                        onPress={() =>
                          setInteractions((current) =>
                            current.filter((_, i) => i !== index),
                          )
                        }
                        isDisabled={busy}
                      >
                        {pt.regression.removeInteraction(`${a} × ${b}`)}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <RegressionSelect
                label={pt.regression.firstFactor}
                items={factorItems}
                selected={firstFactor}
                onSelect={setFirstFactor}
                busy={busy}
              />
              <RegressionSelect
                label={pt.regression.secondFactor}
                items={factorItems}
                selected={secondFactor}
                onSelect={setSecondFactor}
                busy={busy}
              />
              <div>
                <Button
                  onPress={addInteraction}
                  isDisabled={
                    busy ||
                    firstFactor === null ||
                    secondFactor === null ||
                    firstFactor === secondFactor
                  }
                >
                  {pt.regression.addInteraction}
                </Button>
              </div>
            </fieldset>
            {procedure === 'regress' && (
              <RegressionSelect
                label={pt.regression.weightVariable}
                items={[
                  { id: NONE, label: pt.regression.noWeight },
                  ...items.filter((c) => c.id !== validDependent),
                ]}
                selected={validWeight}
                onSelect={setWeight}
                busy={busy}
              />
            )}
            <Checkbox
              isSelected={!intercept}
              isDisabled={busy}
              onChange={(selected) => setIntercept(!selected)}
            >
              {pt.regression.noIntercept}
            </Checkbox>
            <TextField
              value={confidence}
              onChange={setConfidence}
              isDisabled={busy}
              aria-label={pt.regression.confidenceLevel}
            >
              <Label>{pt.regression.confidenceLevel}</Label>
              <Input inputMode="decimal" />
            </TextField>
            <p className={styles.hint}>{pt.regression.confidenceHelp}</p>
            {command !== '' && (
              <p className={styles.hint}>
                {pt.regression.commandPreview}: <code>{command}</code>
              </p>
            )}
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
              <Button onPress={() => void submit()} isDisabled={busy || spec === null}>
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
