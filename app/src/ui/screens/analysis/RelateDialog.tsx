// RELATE cleaning dialog (v1.1 Task 16): field input becomes one
// canonicalized command through `applyCommand`; the note is the owner-approved
// Task 14 assumption text.
import { CleaningShell } from './CleaningShell';
import { pt } from '../../program-strings';

export function RelateDialog({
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
      title="RELATE"
      note={pt.dialogs.relateNote}
      fields={[{ key: 'dataset', label: 'Target dataset', required: true },{ key: 'destinationKey', label: 'Destination key' },{ key: 'sourceKey', label: 'Source key' }]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={(values) => (() => { const d = values.dataset?.trim() ?? ''; const a = values.destinationKey?.trim() ?? ''; const b = values.sourceKey?.trim() ?? ''; return `RELATE ${d}${a === '' || b === '' ? '' : ` ${a}::${b}`} ALL`; })()}
      apply={apply}
    />
  );
}
