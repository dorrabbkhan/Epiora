// The procedure menu (spec §8.2, v1.2 spec §7): FREQ, TABLES,
// MEANS, REGRESS and LOGISTIC, then the working-view cleaning commands.
import {
  Button,
  Menu,
  MenuItem,
  MenuTrigger,
  Popover,
} from '../../components';
import { t } from '../../strings';
import { pt } from '../../program-strings';

export function ProcedureMenu({
  onChoose,
  disabled,
  cleaningDisabled,
}: {
  onChoose: (procedure: string) => void;
  disabled: boolean;
  cleaningDisabled: boolean;
}) {
  return (
    <MenuTrigger>
      <Button isDisabled={disabled}>{t.analysis.procedureMenu}</Button>
      <Popover>
        <Menu
          onAction={(key) => onChoose(String(key))}
        >
          <MenuItem id="freq">{t.analysis.freq}</MenuItem>
          <MenuItem id="tables">{t.analysis.tables}</MenuItem>
          <MenuItem id="means">{t.analysis.means}</MenuItem>
          <MenuItem id="regress" isDisabled={cleaningDisabled}>{pt.commands.regress}</MenuItem>
          <MenuItem id="logistic" isDisabled={cleaningDisabled}>{pt.commands.logistic}</MenuItem>
          <MenuItem id="select" isDisabled={cleaningDisabled}>{pt.commands.select}</MenuItem>
          <MenuItem id="sort" isDisabled={cleaningDisabled}>{pt.commands.sort}</MenuItem>
          <MenuItem id="define" isDisabled={cleaningDisabled}>{pt.commands.define}</MenuItem>
          <MenuItem id="assign" isDisabled={cleaningDisabled}>{pt.commands.assign}</MenuItem>
          <MenuItem id="recode" isDisabled={cleaningDisabled}>{pt.commands.recode}</MenuItem>
          <MenuItem id="merge" isDisabled={cleaningDisabled}>{pt.commands.merge}</MenuItem>
          <MenuItem id="relate" isDisabled={cleaningDisabled}>{pt.commands.relate}</MenuItem>
          <MenuItem id="delete" isDisabled={cleaningDisabled}>{pt.commands.delete}</MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
