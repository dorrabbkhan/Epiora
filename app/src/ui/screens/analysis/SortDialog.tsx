// SORT cleaning dialog (v1.1 Task 16): field input becomes one
// canonicalized command through `applyCommand`; the note is the owner-approved
// Task 14 assumption text.
import { CleaningShell, rawCommand } from './CleaningShell';
import { pt } from '../../program-strings';

export function SortDialog({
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
      title="SORT"
      note={pt.dialogs.sortNote}
      fields={[{ key: 'variables', label: 'Variables', required: true },{ key: 'order', label: 'Order' }]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={(values) => rawCommand(`SORT ${values.variables?.trim() ?? ''}${(values.order ?? '').toLowerCase().startsWith('desc') ? ' DESCENDING' : ''}`)}
      apply={apply}
    />
  );
}
