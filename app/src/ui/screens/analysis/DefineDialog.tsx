// DEFINE cleaning dialog (v1.1 Task 16): the typed and expression
// grammar forms are separate modes; each becomes an engine command
// object printed by `printCommand` before `applyCommand`.
import { CleaningShell } from './CleaningShell';
import { pt } from '../../program-strings';

const TYPES = [
  { value: 'real', label: pt.dialogs.defineTypeNumeric },
  { value: 'text', label: pt.dialogs.defineTypeTextInput },
  { value: 'boolean', label: pt.dialogs.defineTypeYn },
  { value: 'date', label: pt.dialogs.defineTypeDate },
  { value: 'time', label: pt.dialogs.defineTypeTime },
  { value: 'date_time', label: pt.dialogs.defineTypeDateTime },
];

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
      fields={[
        { key: 'name', label: pt.dialogs.defineName, required: true },
        {
          key: 'expression',
          label: pt.dialogs.defineExpression,
          required: true,
          visibleWhen: { key: 'mode', value: 'expression' },
        },
      ]}
      radioGroups={[
        {
          key: 'mode',
          label: pt.dialogs.defineMode,
          defaultValue: 'typed',
          options: [
            { value: 'typed', label: pt.dialogs.defineTyped },
            { value: 'expression', label: pt.dialogs.defineExpressionMode },
          ],
        },
        {
          key: 'type',
          label: pt.dialogs.defineType,
          defaultValue: 'real',
          options: [...TYPES],
          visibleWhen: { key: 'mode', value: 'typed' },
        },
      ]}
      open={open}
      onOpenChange={onOpenChange}
      buildCommand={async (values, parseExpression) => {
        const name = values.name?.trim() ?? '';
        if (values.mode === 'expression') {
          return {
            define_expr: {
              name,
              expr: await parseExpression(values.expression?.trim() ?? ''),
              scope: 'standard',
            },
          };
        }
        return { define: { name, ty: values.type ?? 'real', scope: 'standard' } };
      }}
      apply={apply}
    />
  );
}
