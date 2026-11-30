// RECODE cleaning dialog (v1.1 Task 16): field input becomes one
// canonicalized command through `applyCommand`; the note is the owner-approved
// Task 14 assumption text.
import { CleaningShell, type CommandObject } from './CleaningShell';
import { pt } from '../../program-strings';

export function RecodeDialog({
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
      title="RECODE"
      note={pt.dialogs.recodeNote}
      fields={[{ key: 'source', label: 'Source variable', required: true },{ key: 'target', label: 'Target variable', required: true },{ key: 'rules', label: 'Rules', required: true, multiline: true }]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={async (values, _parseExpression, parseCommand) =>
        (await parseCommand(
          `RECODE ${values.source?.trim() ?? ''} TO ${values.target?.trim() ?? ''}\n${values.rules?.trim() ?? ''}\nEND`,
        )) as CommandObject
      }
      apply={apply}
    />
  );
}
