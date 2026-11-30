// SELECT cleaning dialog (v1.1 Task 16): field input becomes one
// canonicalized command through `applyCommand`; the note is the owner-approved
// Task 14 assumption text.
import { CleaningShell } from './CleaningShell';
import { pt } from '../../program-strings';

export function SelectDialog({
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
      title="SELECT"
      note={pt.dialogs.selectNote}
      fields={[{ key: 'expression', label: 'Expression', required: true }]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={async (values, parseExpression) => ({
        select: await parseExpression(values.expression?.trim() ?? ''),
      })}
      apply={apply}
    />
  );
}
