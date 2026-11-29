// RELATE cleaning dialog (v1.1 Task 16): field input becomes one
// canonicalized command through `applyCommand`; the note is the owner-approved
// Task 14 assumption text.
import { CleaningShell } from './CleaningShell';
import { relateCommand } from './relate-command';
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
      fields={[
        { key: 'dataset', label: pt.dialogs.relateDataset, required: true },
        { key: 'destinationKey', label: pt.dialogs.relateDestinationKey },
        { key: 'sourceKey', label: pt.dialogs.relateSourceKey },
      ]}
      radioGroups={[
        {
          key: 'joinMode',
          label: pt.dialogs.relateJoinMode,
          defaultValue: 'matching',
          options: [
            { value: 'matching', label: pt.dialogs.relateMatching },
            { value: 'all', label: pt.dialogs.relateAll },
          ],
        },
      ]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={(values) =>
        relateCommand({
          dataset: values.dataset ?? '',
          destinationKey: values.destinationKey ?? '',
          sourceKey: values.sourceKey ?? '',
          joinMode: values.joinMode === 'all' ? 'all' : 'matching',
        })
      }
      apply={apply}
    />
  );
}
