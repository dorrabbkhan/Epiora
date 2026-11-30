// Shared controlled shell for the Task 16 cleaning dialogs. Each
// dialog stays a thin field+command definition; command application,
// canonical insertion and recipe mutation live in the Analysis route.
import { useState } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  FieldError,
  Heading,
  Input,
  Label,
  Modal,
  ModalOverlay,
  Radio,
  RadioGroup,
  TextArea,
  TextField,
} from '../../components';
import { RpcError } from '../../../worker/errors';
import { dataApi } from '../../../worker/client';
import { t } from '../../strings';
import { pt } from '../../program-strings';
import styles from './analysis.module.css';

export interface CleaningField {
  key: string;
  label: string;
  multiline?: boolean;
  required?: boolean;
  visibleWhen?: { key: string; value: string };
}

export type ParseExpression = (text: string) => Promise<unknown>;
export type CommandObject = Record<string, unknown>;
export type CommandBuilder = (
  values: Record<string, string>,
  parseExpression: ParseExpression,
) => CommandObject | Promise<CommandObject>;

const RAW_COMMAND = '__epioraRawCommand';

/** Explicit temporary escape hatch for dialogs whose free-text grammar is
 *  not cheap to structure (SORT's key list and RECODE's rules); every
 *  other dialog returns the engine command object `printCommand` consumes. */
export function rawCommand(text: string): CommandObject {
  return { [RAW_COMMAND]: text };
}

export interface CleaningCheckbox {
  key: string;
  label: string;
}

export interface CleaningRadioGroup {
  key: string;
  label: string;
  defaultValue: string;
  options: { value: string; label: string }[];
  visibleWhen?: { key: string; value: string };
}

export function CleaningShell({
  title,
  note,
  fields,
  checkboxes = [],
  radioGroups = [],
  open,
  onOpenChange,
  buildCommand,
  canApply,
  apply,
}: {
  title: string;
  note: string;
  fields: CleaningField[];
  checkboxes?: CleaningCheckbox[];
  radioGroups?: CleaningRadioGroup[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  buildCommand: CommandBuilder;
  canApply?: ((values: Record<string, string>) => boolean) | undefined;
  apply: (command: string) => Promise<void>;
}) {
  const defaults = () =>
    Object.fromEntries(radioGroups.map((group) => [group.key, group.defaultValue]));
  const [values, setValues] = useState<Record<string, string>>(defaults);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ detail: string; message: string } | null>(null);
  const visible = <T extends { visibleWhen?: { key: string; value: string } }>(items: T[]) =>
    items.filter(
      (item) =>
        item.visibleWhen === undefined || values[item.visibleWhen.key] === item.visibleWhen.value,
    );
  const visibleFields = visible(fields);
  const visibleRadioGroups = visible(radioGroups);
  const ready =
    visibleFields.every((f) => f.required !== true || (values[f.key] ?? '').trim() !== '') &&
    (canApply?.(values) ?? true);

  async function submit(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const built = await buildCommand(values, (text) => dataApi.parseExpression(text));
      const raw = built[RAW_COMMAND];
      const command = typeof raw === 'string' ? raw : await dataApi.printCommand(built);
      await apply(command);
      setValues(defaults());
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
  }

  return (
    <ModalOverlay isOpen={open} onOpenChange={onOpenChange} isDismissable>
      <Modal>
        <Dialog aria-label={title}>
          <Heading slot="title">{title}</Heading>
          <div className={styles.form} aria-busy={busy}>
            <p className={styles.hint}>{note}</p>
            {visibleFields.map((field) => (
              <TextField
                key={field.key}
                value={values[field.key] ?? ''}
                onChange={(value) => setValues({ ...values, [field.key]: value })}
                isDisabled={busy}
              >
                <Label>{field.label}</Label>
                {field.multiline === true ? <TextArea rows={5} /> : <Input />}
              </TextField>
            ))}
            {visibleRadioGroups.map((group) => (
              <RadioGroup
                key={group.key}
                value={values[group.key] ?? group.defaultValue}
                isDisabled={busy}
                onChange={(value) => setValues({ ...values, [group.key]: value })}
              >
                <Label>{group.label}</Label>
                {group.options.map((option) => (
                  <Radio key={option.value} value={option.value}>
                    {option.label}
                  </Radio>
                ))}
              </RadioGroup>
            ))}
            {checkboxes.map((box) => (
              <Checkbox
                key={box.key}
                isSelected={values[box.key] === 'true'}
                isDisabled={busy}
                onChange={(selected) =>
                  setValues({ ...values, [box.key]: selected ? 'true' : 'false' })
                }
              >
                {box.label}
              </Checkbox>
            ))}
            {error !== null && (
              <div role="alert">
                <FieldError>
                  {(t.errors as Record<string, string>)[error.detail] ?? t.errors.internal_error}
                </FieldError>
                <p>{error.message}</p>
                <Button onPress={() => void submit()} isDisabled={busy}>
                  {t.analysis.retry}
                </Button>
              </div>
            )}
            <div className={styles.actions}>
              <Button onPress={() => void submit()} isDisabled={busy || !ready}>
                {pt.dialogs.apply}
              </Button>
              <Button slot="close">{t.common.cancel}</Button>
            </div>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
