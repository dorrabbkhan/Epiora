// DELETE/UNDELETE cleaning dialog (v1.1 Task 16): the expression or
// explicit UNDELETE choice becomes one canonicalized command through
// `applyCommand`; the note is the owner-approved Task 14 assumption text.
import { CleaningShell } from './CleaningShell';
import { pt } from '../../program-strings';

export function DeleteDialog({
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
      title="DELETE"
      note={pt.dialogs.deleteNote}
      fields={[{ key: 'expression', label: 'Expression' }]}
      checkboxes={[{ key: 'undelete', label: 'UNDELETE' }]}
      open={open}
      onOpenChange={onOpenChange}
      canApply={(values) =>
        values.undelete === 'true' || (values.expression ?? '').trim() !== ''
      }
      buildCommand={async (values, parseExpression) =>
        values.undelete === 'true'
          ? { undelete: null }
          : { delete_records: await parseExpression(values.expression?.trim() ?? '') }
      }
      apply={apply}
    />
  );
}
