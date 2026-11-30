// ASSIGN cleaning dialog (v1.1 Task 16): field input becomes one
// canonicalized command through `applyCommand`; the note is the owner-approved
// Task 14 assumption text.
import { CleaningShell } from './CleaningShell';
import { pt } from '../../program-strings';

export function AssignDialog({
  open,
  onOpenChange,
  apply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apply: (command: string) => Promise<void>;
}) {
  return (
    <CleaningShell
      title="ASSIGN"
      note={pt.dialogs.assignNote}
      fields={[{ key: 'target', label: 'Target variable', required: true },{ key: 'expression', label: 'Expression', required: true }]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={async (values, parseExpression) => ({
        assign: {
          name: values.target?.trim() ?? '',
          expr: await parseExpression(values.expression?.trim() ?? ''),
        },
      })}
      apply={apply}
    />
  );
}
