// PERMANENT DEFINE persistence (v1.1 spec §5.1): a permanent variable
// is project state as well as a recipe step. After a DEFINE replays
// successfully, its canonical type and expression text are upserted so
// the next session on any dataset in the project opens with it.

import { gridPage } from './snapshot-codec';
import type { SessionMem } from './lang';
import * as sessionsRepo from '../store/repo/sessions';
import type { Store } from '../store/types';
import type { ValueType } from '@import-types/ValueType';

interface DefineJson {
  define?: { name?: string; scope?: string };
  define_expr?: { name?: string; scope?: string };
  undefine?: string;
}

function typeWord(ty: ValueType): string {
  switch (ty) {
    case 'text':
      return 'TEXTINPUT';
    case 'boolean':
      return 'YN';
    case 'date':
      return 'DATEFORMAT';
    case 'time':
      return 'TIMEFORMAT';
    case 'date_time':
      return 'DATETIMEFORMAT';
    default:
      return 'NUMERIC';
  }
}

function expressionText(canonical: string, name: string): string | null {
  const match = new RegExp(`^DEFINE\\s+${name}\\s*=\\s*([\\s\\S]*)\\s+PERMANENT$`).exec(canonical);
  return match?.[1] ?? null;
}

/** Upsert or remove the project row for one successfully applied
 *  PERMANENT-variable command; every other command leaves the table alone. */
export async function storePermanentDefine(
  store: Store,
  s: SessionMem,
  commandJson: unknown,
  canonical: string,
): Promise<void> {
  const command = commandJson as DefineJson;
  if (typeof command.undefine === 'string') {
    await sessionsRepo.removePermanentVar(store, s.projectId, command.undefine);
    return;
  }
  const expr = command.define_expr?.scope === 'permanent' ? command.define_expr : null;
  const typed = command.define?.scope === 'permanent' ? command.define : null;
  const name = expr?.name ?? typed?.name;
  if (name === undefined || s.view === null) return;
  const column = gridPage(s.view, 0, 0).columns.find(
    (c) => c.name.toLowerCase() === name.toLowerCase(),
  );
  if (column === undefined) return;
  await sessionsRepo.putPermanentVar(store, {
    projectId: s.projectId,
    name,
    type: typeWord(column.type),
    exprText: expr === null ? null : expressionText(canonical, name),
  });
}
