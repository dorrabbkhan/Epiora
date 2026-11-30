// MERGE cleaning dialog (v1.1 Task 16): structured fields become one
// engine command object printed by `printCommand`; the note is the
// owner-approved Task 14 assumption text.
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
      fields={[{ key: 'dataset', label: 'Target dataset', required: true },{ key: 'destinationKey', label: 'Destination key', required: true },{ key: 'sourceKey', label: 'Source key', required: true }]}
      radioGroups={[
        {
          key: 'mode',
          label: pt.dialogs.mergeMode,
          defaultValue: 'match_or_insert',
          options: [
            { value: 'match_or_insert', label: pt.dialogs.mergeMatchOrInsert },
            { value: 'update', label: pt.dialogs.mergeUpdate },
            { value: 'append', label: pt.dialogs.mergeAppend },
          ],
        },
      ]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={(values) => ({
        merge: {
          dataset: {
            name: values.dataset?.trim() ?? '',
            join: 'matching',
          },
          keys: [[values.destinationKey?.trim() ?? '', values.sourceKey?.trim() ?? '']],
          mode: values.mode ?? 'match_or_insert',
        },
      })}
      apply={apply}
    />
  );
}
