// Public `/register` route (v1.1 plan Task 17, spec §6.1/§7.3): the
// command register exactly as lang-wasm `register()` returns it, with
// the Task 14 method-choice notes supplied as app strings.
import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { dataApi } from '../../worker/client';
import type { RegisterEntry } from '../../worker/api';
import { t } from '../strings';
import styles from '../screens/validation/validation.module.css';

const SCALAR_METHOD_FUNCTIONS = new Set([
  'ABS', 'COS', 'DAY', 'DAYS', 'EPIWEEK', 'EXP', 'FINDTEXT', 'FORMAT', 'HOUR', 'HOURS',
  'LN', 'LOG', 'MINUTE', 'MINUTES', 'MONTH', 'MONTHS', 'NUMTODATE', 'NUMTOTIME',
  'PFROMZ', 'POISSONLCL', 'POISSONUCL', 'ROUND', 'SECOND', 'SECONDS', 'SIN', 'SQRT',
  'STEP', 'STRLEN', 'SUBSTRING', 'TAN', 'TRUNC', 'TXTTODATE', 'TXTTONUM', 'UPPERCASE',
  'YEAR', 'YEARS', 'ZSCORE',
]);

function methodChoice(entry: RegisterEntry, functionEntry = false): string {
  if (functionEntry && SCALAR_METHOD_FUNCTIONS.has(entry.name)) return t.methodChoices.scalarFunctions;
  const choices = t.methodChoices.commands as Record<string, string>;
  return choices[entry.name] ?? t.register.notAvailable;
}

function RegisterTable({
  caption,
  entries,
  functions = false,
}: {
  caption: string;
  entries: RegisterEntry[];
  functions?: boolean;
}) {
  const captionId = useId();
  return (
    <div className={styles.tableWrap} role="region" aria-labelledby={captionId} tabIndex={0}>
      <table role="grid" aria-label={caption} className={styles.table}>
        <caption id={captionId}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t.register.nameCol}</th>
            <th scope="col">{t.register.grammarCol}</th>
            <th scope="col">{t.register.statusCol}</th>
            <th scope="col">{t.register.dataCol}</th>
            <th scope="col">{t.register.versionCol}</th>
            <th scope="col">{t.register.optionsCol}</th>
            <th scope="col">{t.register.reasonCol}</th>
            <th scope="col">{t.register.methodCol}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.name}>
              <td>{entry.name}</td>
              <td>{entry.grammar ?? t.register.notAvailable}</td>
              <td>{entry.status}</td>
              <td>{entry.affects_data === true ? t.register.yes : t.register.no}</td>
              <td>{entry.version ?? t.register.notAvailable}</td>
              <td>{(entry.options ?? []).join('; ') || t.register.notAvailable}</td>
              <td>{entry.reason || t.register.notAvailable}</td>
              <td>{methodChoice(entry, functions)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RegisterScreen() {
  const register = useQuery({
    queryKey: ['command-register'],
    queryFn: () => dataApi.commandRegister(),
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (register.isPending) return <div><h1>{t.register.title}</h1><p>{t.common.loading}</p></div>;
  if (register.isError || register.data === undefined) {
    return <div><h1>{t.register.title}</h1><p role="alert">{t.register.error}</p></div>;
  }
  const data = register.data;
  return (
    <div className={styles.layout}>
      <h1>{t.register.title}</h1>
      <p>{t.register.intro}</p>
      <section aria-label={t.register.commands}>
        <h2>{t.register.commands}</h2>
        <RegisterTable caption={t.register.commands} entries={data.commands} />
      </section>
      <section aria-label={t.register.functions}>
        <h2>{t.register.functions}</h2>
        <RegisterTable caption={t.register.functions} entries={data.functions} functions />
      </section>
      <section aria-label={t.register.fieldTypes}>
        <h2>{t.register.fieldTypes}</h2>
        <div
          className={styles.tableWrap}
          role="region"
          aria-labelledby="field-types-caption"
          tabIndex={0}
        >
          <table role="grid" aria-label={t.register.fieldTypes} className={styles.table}>
            <caption id="field-types-caption">{t.register.fieldTypes}</caption>
            <thead>
              <tr>
                <th scope="col">{t.register.nameCol}</th>
                <th scope="col">{t.register.typeCol}</th>
                <th scope="col">{t.register.statusCol}</th>
                <th scope="col">{t.register.versionCol}</th>
              </tr>
            </thead>
            <tbody>
              {data.field_types.map((entry) => (
                <tr key={entry.name}>
                  <td>{entry.name}</td>
                  <td>{entry.epiora_type ?? t.register.notAvailable}</td>
                  <td>{entry.status}</td>
                  <td>{entry.version ?? t.register.notAvailable}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-label={t.register.modules}>
        <h2>{t.register.modules}</h2>
        <div
          className={styles.tableWrap}
          role="region"
          aria-labelledby="modules-caption"
          tabIndex={0}
        >
          <table role="grid" aria-label={t.register.modules} className={styles.table}>
            <caption id="modules-caption">{t.register.modules}</caption>
            <thead>
              <tr>
                <th scope="col">{t.register.moduleCol}</th>
                <th scope="col">{t.register.featureCol}</th>
                <th scope="col">{t.register.versionCol}</th>
              </tr>
            </thead>
            <tbody>
              {data.modules.map((entry, index) => (
                <tr key={`${entry.module}:${entry.feature}:${index}`}>
                  <td>{entry.module}</td>
                  <td>{entry.feature}</td>
                  <td>{entry.version ?? t.register.notAvailable}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
