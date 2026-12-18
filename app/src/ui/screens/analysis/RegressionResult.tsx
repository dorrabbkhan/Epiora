// Stored REGRESS/LOGISTIC result tables (v1.2 plan Task 9): the
// coefficient table is semantic tabular markup whose undefined cells
// state their reason in visible text; assumption notes sit directly
// beneath it; model-fit and ANOVA tables expose the same concrete
// explain paths as every other procedure result.
import type { LinearResult } from '@engine-types/LinearResult';
import type { LogisticResult } from '@engine-types/LogisticResult';
import type { Note } from '@engine-types/Note';
import { Button } from '../../components';
import { et } from '../../../explain';
import { noteAnchor, statLink } from '../../../explain/notes';
import { NotesList } from '../NotesList';
import { t } from '../../strings';
import {
  estimateText,
  intervalText,
  linearAnovaRows,
  linearCoefficientRows,
  linearFitRows,
  logisticCoefficientRows,
  logisticFitRows,
  type RegressionAnovaRow,
  type RegressionCoefficientRow,
} from './regression-format';
import { type ExplainHandler, type StatRow } from './stats-table';

function ExplainButton({
  row,
  onExplain,
}: {
  row: StatRow;
  onExplain: ExplainHandler | undefined;
}) {
  if (onExplain === undefined || row.stats === undefined || row.stats.length === 0) {
    return null;
  }
  return <Button onPress={() => onExplain(row)}>{et.explain}</Button>;
}

function anchorOf(row: { stats?: StatRow['stats'] }): string | undefined {
  return row.stats !== undefined && row.stats.length > 0
    ? noteAnchor(row.stats[0]!.path)
    : undefined;
}

function LinearCoefficientCells({ row }: { row: RegressionCoefficientRow }) {
  return (
    <>
      <td>{estimateText(row.coef)}</td>
      <td>{estimateText(row.se)}</td>
      <td>{estimateText(row.test)}</td>
      <td>{estimateText(row.p, 'p')}</td>
      <td>{intervalText(row.ciLower!, row.ciUpper!)}</td>
    </>
  );
}

function LogisticCoefficientCells({ row }: { row: RegressionCoefficientRow }) {
  return (
    <>
      <td>{estimateText(row.coef)}</td>
      <td>{estimateText(row.oddsRatio!)}</td>
      <td>{intervalText(row.orCiLower!, row.orCiUpper!)}</td>
      <td>{estimateText(row.se)}</td>
      <td>{estimateText(row.test)}</td>
      <td>{estimateText(row.p, 'p')}</td>
    </>
  );
}

function CoefficientTable({
  procedure,
  result,
  onExplain,
}: {
  procedure: 'regress' | 'logistic';
  result: LinearResult | LogisticResult;
  onExplain: ExplainHandler | undefined;
}) {
  const logistic = procedure === 'logistic';
  const rows = logistic
    ? logisticCoefficientRows(result as LogisticResult)
    : linearCoefficientRows(result as LinearResult);
  return (
    <table>
      <caption>{t.analysis.regressionCoefficientsCaption}</caption>
      <thead>
        <tr>
          <th scope="col">{t.analysis.termCol}</th>
          <th scope="col">{t.analysis.coefficientCol}</th>
          {logistic ? (
            <>
              <th scope="col">{t.analysis.oddsRatio}</th>
              <th scope="col">{t.analysis.orCiCol}</th>
            </>
          ) : null}
          <th scope="col">{t.analysis.stdErrorCol}</th>
          <th scope="col">{logistic ? 'z' : 't'}</th>
          <th scope="col">{t.analysis.pValueCol}</th>
          {!logistic && <th scope="col">{t.analysis.regressionCiCol}</th>}
          {onExplain !== undefined && <th scope="col">{et.explain}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} id={anchorOf(row)}>
            <th scope="row">{row.label}</th>
            {logistic ? (
              <LogisticCoefficientCells row={row} />
            ) : (
              <LinearCoefficientCells row={row} />
            )}
            {onExplain !== undefined && (
              <td>
                <ExplainButton row={row} onExplain={onExplain} />
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RegressionFitTable({
  caption,
  rows,
  onExplain,
}: {
  caption: string;
  rows: StatRow[];
  onExplain: ExplainHandler | undefined;
}) {
  const explainable = onExplain !== undefined;
  return (
    <table>
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{t.analysis.statisticCol}</th>
          <th scope="col">{t.analysis.estimateCol}</th>
          <th scope="col">{t.analysis.ciCol}</th>
          <th scope="col">{t.analysis.pValueCol}</th>
          {explainable && <th scope="col">{et.explain}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index} id={anchorOf(row)}>
            <th scope="row">{row.label}</th>
            <td>{row.estimate === undefined ? '' : estimateText(row.estimate)}</td>
            <td>
              {row.ci === undefined
                ? ''
                : intervalText(row.ci.lower, row.ci.upper)}
            </td>
            <td>{row.p === undefined ? '' : estimateText(row.p, 'p')}</td>
            {explainable && (
              <td>
                <ExplainButton row={row} onExplain={onExplain} />
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LinearAnovaTable({
  rows,
  onExplain,
}: {
  rows: RegressionAnovaRow[];
  onExplain: ExplainHandler | undefined;
}) {
  return (
    <table>
      <caption>{t.analysis.regressionAnovaCaption}</caption>
      <thead>
        <tr>
          <th scope="col">{t.analysis.statisticCol}</th>
          <th scope="col">{t.analysis.dfLabel}</th>
          <th scope="col">{t.analysis.ssCol}</th>
          <th scope="col">{t.analysis.msCol}</th>
          {onExplain !== undefined && <th scope="col">{et.explain}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} id={anchorOf(row)}>
            <th scope="row">{row.label}</th>
            <td>{estimateText(row.df)}</td>
            <td>{estimateText(row.ss)}</td>
            <td>{estimateText(row.ms)}</td>
            {onExplain !== undefined && (
              <td>
                <ExplainButton row={row} onExplain={onExplain} />
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RegressionResult({
  procedure,
  result,
  notes = [],
  onExplain,
}: {
  procedure: 'regress' | 'logistic';
  result: LinearResult | LogisticResult;
  notes?: Note[] | undefined;
  onExplain?: ExplainHandler | undefined;
}) {
  return (
    <>
      <CoefficientTable procedure={procedure} result={result} onExplain={onExplain} />
      <NotesList notes={notes} linkFor={statLink} />
      {procedure === 'regress' ? (
        <>
          <RegressionFitTable
            caption={t.analysis.modelFitCaption}
            rows={linearFitRows(result as LinearResult)}
            onExplain={onExplain}
          />
          <LinearAnovaTable
            rows={linearAnovaRows(result as LinearResult)}
            onExplain={onExplain}
          />
        </>
      ) : (
        <RegressionFitTable
          caption={t.analysis.modelFitCaption}
          rows={logisticFitRows(result as LogisticResult)}
          onExplain={onExplain}
        />
      )}
    </>
  );
}
