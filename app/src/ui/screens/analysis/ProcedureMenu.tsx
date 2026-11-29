// The procedure menu (spec §8.2): FREQ, TABLES and MEANS, each opening
// its options dialog.
import {
  Button,
  Menu,
  MenuItem,
  MenuTrigger,
  Popover,
} from '../../components';
import { t } from '../../strings';

export function ProcedureMenu({
  onChoose,
  disabled,
}: {
  onChoose: (procedure: string) => void;
  disabled: boolean;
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
          <MenuItem id="select">SELECT</MenuItem>
          <MenuItem id="sort">SORT</MenuItem>
          <MenuItem id="define">DEFINE</MenuItem>
          <MenuItem id="assign">ASSIGN</MenuItem>
          <MenuItem id="recode">RECODE</MenuItem>
          <MenuItem id="merge">MERGE</MenuItem>
          <MenuItem id="relate">RELATE</MenuItem>
          <MenuItem id="delete">DELETE</MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
