// MERGE cleaning dialog (v1.1 Task 16): field input becomes one
// canonicalized command through `applyCommand`; the note is the owner-approved
// Task 14 assumption text.
import { CleaningShell } from './CleaningShell';
import { pt } from '../../program-strings';

export function MergeDialog({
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
      title="MERGE"
      note={pt.dialogs.mergeNote}
      fields={[{ key: 'dataset', label: 'Target dataset', required: true },{ key: 'destinationKey', label: 'Destination key', required: true },{ key: 'sourceKey', label: 'Source key', required: true },{ key: 'mode', label: 'Mode' }]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={(values) => `MERGE ${values.dataset?.trim() ?? ''} ${values.destinationKey?.trim() ?? ''}::${values.sourceKey?.trim() ?? ''}${(values.mode ?? '').trim() === '' ? '' : ` ${(values.mode ?? '').trim().toUpperCase()}`}`}
      apply={apply}
    />
  );
}
