// SORT cleaning dialog (v1.1 Task 16): field input becomes one
// canonicalized command through `applyCommand`; the note is the owner-approved
// Task 14 assumption text.
import { CleaningShell } from './CleaningShell';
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
      buildCommand={(values) => {
        const order = (values.order ?? '').toLowerCase().startsWith('desc') ? 'desc' : 'asc';
        const variables = (values.variables ?? '').trim().split(/\s+/).filter((name) => name !== '');
        return { sort: variables.map((name) => [name, order]) };
      }}
      apply={apply}
    />
  );
}
