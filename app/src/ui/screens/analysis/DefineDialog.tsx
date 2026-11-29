// DEFINE cleaning dialog (v1.1 Task 16): field input becomes one
// canonicalized command through `applyCommand`; the note is the owner-approved
// Task 14 assumption text.
import { CleaningShell } from './CleaningShell';
import { pt } from '../../program-strings';

export function DefineDialog({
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
      title="DEFINE"
      note={pt.dialogs.defineNote}
      fields={[{ key: 'name', label: 'Name', required: true },{ key: 'type', label: 'Type', required: true },{ key: 'expression', label: 'Expression' }]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={(values) => `DEFINE ${values.name?.trim() ?? ''} ${(values.type?.trim() || 'NUMERIC').toUpperCase()}${(values.expression ?? '').trim() === '' ? '' : ` = ${values.expression?.trim() ?? ''}`}`}
      apply={apply}
    />
  );
}
