// The analysis workspace (v0.3 plan Task 12; v1.1 plan Task 16): the
// procedure/cleaning menu and dataset picker at left; working-view
// bar, program editor and output log in the analysis surface. Dialogs
// either run procedures as before or append canonical cleaning
// commands through `applyCommand`; the program editor runs whole
// programs through the worker planner.
import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { FreqOptions } from '@engine-types/FreqOptions';
import type { MeansOptions } from '@engine-types/MeansOptions';
import type { TablesOptions } from '@engine-types/TablesOptions';
import { useDatasets, useRuns, useVersions } from '../queries';
import { dataApi } from '../../worker/client';
import { RpcError } from '../../worker/errors';
import type { GridPage, ProgramEvent, RunRecord, Session, SessionState } from '../../worker/api';
import { EmptyState } from '../screens/EmptyState';
import { DatasetPicker } from '../screens/analysis/DatasetPicker';
import { FreqDialog } from '../screens/analysis/FreqDialog';
import { MeansDialog } from '../screens/analysis/MeansDialog';
import { OutputLog } from '../screens/analysis/OutputLog';
import { ProcedureMenu } from '../screens/analysis/ProcedureMenu';
import { cardTitle } from '../screens/analysis/ResultCard';
import { TablesDialog } from '../screens/analysis/TablesDialog';
import { SelectDialog } from '../screens/analysis/SelectDialog';
import { SortDialog } from '../screens/analysis/SortDialog';
import { DefineDialog } from '../screens/analysis/DefineDialog';
import { AssignDialog } from '../screens/analysis/AssignDialog';
import { RecodeDialog } from '../screens/analysis/RecodeDialog';
import { MergeDialog } from '../screens/analysis/MergeDialog';
import { RelateDialog } from '../screens/analysis/RelateDialog';
import { RegressionDialog } from '../screens/analysis/RegressionDialog';
import { DeleteDialog } from '../screens/analysis/DeleteDialog';
import { WorkingViewBar } from '../screens/analysis/WorkingViewBar';
import type { ProcedureSource } from '../screens/analysis/procedure-source';
import { ProgramEditor, type EditorRunResult } from '../screens/program/ProgramEditor';
import { t } from '../strings';
import { pt } from '../program-strings';
import styles from './routes.module.css';
import analysisStyles from '../screens/analysis/analysis.module.css';

type DialogKind =
  | 'freq'
  | 'tables'
  | 'means'
  | 'regress'
  | 'logistic'
  | 'select'
  | 'sort'
  | 'define'
  | 'assign'
  | 'recode'
  | 'merge'
  | 'relate'
  | 'delete';

export function AnalysisScreen({ project }: { project: string }) {
  const datasets = useDatasets(project);
  const runs = useRuns(project);
  const qc = useQueryClient();
  const [datasetId, setDatasetId] = useState<string | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [announce, setAnnounce] = useState<string | null>(null);
  const [programText, setProgramText] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [sessionState, setSessionState] = useState<SessionState | null>(null);
  const [sessionColumns, setSessionColumns] = useState<GridPage['columns'] | null>(null);
  const [rowCount, setRowCount] = useState<number | null>(null);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [writeStatus, setWriteStatus] = useState('');

  const all = datasets.data ?? [];
  const analysable = all.filter((d) => d.currentVersion > 0);
  const dataset = analysable.find((d) => d.id === datasetId) ?? analysable[0];
  const versions = useVersions(dataset?.id ?? '');
  const versionNumber = version ?? dataset?.currentVersion ?? 0;
  const nameOf = new Map(all.map((d) => [d.id, d.name]));
  const versionColumns = useQuery({
    queryKey: ['columns', dataset?.id ?? '', versionNumber],
    enabled: dataset !== undefined && versionNumber > 0,
    queryFn: async (): Promise<GridPage['columns']> => {
      if (dataset === undefined) return [];
      return (await dataApi.getVersionPage(dataset.id, versionNumber, 0, 1)).columns;
    },
    staleTime: Infinity,
  });

  useEffect(() => {
    if (dataset === undefined || versionNumber === 0) return;
    let live = true;
    setSessionBusy(true);
    setSession(null);
    setSessionState(null);
    setSessionColumns(null);
    setRowCount(null);
    setSessionError(null);
    void dataApi
      .openOrResumeSession(project, dataset.id, versionNumber)
      .then(async (opened) => {
        if (!live) return;
        setSession(opened);
        setSessionState(opened.state);
        const page = await dataApi.getSessionPage(opened.sessionId, 0, 1);
        if (live) {
          setRowCount(page.total);
          setSessionColumns(page.columns);
        }
      })
      .catch((e: unknown) => {
        if (!live) return;
        setSessionError(
          e instanceof RpcError
            ? `${pt.session.openFailed} ${e.userMessage}`
            : pt.session.openFailed,
        );
      })
      .finally(() => {
        if (live) setSessionBusy(false);
      });
    return () => {
      live = false;
    };
  }, [project, dataset, versionNumber]);

  const onRan = (run: RunRecord) => {
    void qc.invalidateQueries({ queryKey: ['runs', project] });
    setAnnounce(t.analysis.announce(cardTitle(run, nameOf.get(run.datasetId) ?? run.datasetId)));
  };

  const appendProgram = (command: string) => {
    if (command.trim() === '') return;
    setProgramText((text) => (text.trim() === '' ? command : `${text.replace(/\s+$/, '')}\n${command}`));
  };

  const refreshSession = async (state: SessionState) => {
    setSessionState(state);
    const page = await dataApi.getSessionPage(state.sessionId, 0, 1);
    setRowCount(page.total);
    setSessionColumns(page.columns);
  };

  const applyCleaning = async (command: string) => {
    if (session === null) return;
    setSessionBusy(true);
    try {
      const before = sessionState?.steps.length ?? 0;
      const state = await dataApi.applyCommand(session.sessionId, command);
      await refreshSession(state);
      if (state.steps.length > before) appendProgram(state.steps[state.steps.length - 1] ?? '');
    } finally {
      setSessionBusy(false);
    }
  };

  const runProgramText = async (text: string): Promise<EditorRunResult> => {
    if (session === null || text.trim() === '') return { unsupported: [], output: [] };
    setSessionBusy(true);
    try {
      const output: ProgramEvent[] = [];
      const run = await dataApi.runProgram(session.sessionId, text, (event) => {
        if (event.kind === 'note' || event.kind === 'list') output.push(event);
      });
      await refreshSession(run.state);
      void qc.invalidateQueries({ queryKey: ['runs', project] });
      return {
        unsupported: [
          ...new Set(
            run.events.filter((e) => e.kind === 'unsupported').map((e) => e.detail),
          ),
        ],
        output,
      };
    } finally {
      setSessionBusy(false);
    }
  };

  const runRegressionCommand = async (command: string) => {
    appendProgram(command);
    await runProgramText(command);
  };

  const writeWorkingView = async () => {
    if (session === null) return;
    setSessionBusy(true);
    try {
      const written = await dataApi.writeSession(session.sessionId);
      setWriteStatus(`${pt.workingView.savedVersion} ${written.version}.`);
      await qc.invalidateQueries({ queryKey: ['datasets', project] });
      await qc.invalidateQueries({ queryKey: ['versions', session.datasetId] });
    } finally {
      setSessionBusy(false);
    }
  };

  const closeWorkingView = async () => {
    if (session === null) return;
    setSessionBusy(true);
    try {
      await refreshSession(await dataApi.applyCommand(session.sessionId, 'CANCEL READ'));
    } finally {
      setSessionBusy(false);
    }
  };

  const undoLast = async () => {
    if (session === null) return;
    setSessionBusy(true);
    try {
      await refreshSession(await dataApi.undoLast(session.sessionId));
    } finally {
      setSessionBusy(false);
    }
  };

  const useWorkingView = session !== null && (sessionState?.steps.length ?? 0) > 0;
  const procedureSource: ProcedureSource = {
    columns: useWorkingView ? sessionColumns : (versionColumns.data ?? null),
    readPage: (offset, limit) => {
      if (useWorkingView && session !== null) {
        return dataApi.getSessionPage(session.sessionId, offset, limit);
      }
      if (dataset !== undefined) {
        return dataApi.getVersionPage(dataset.id, versionNumber, offset, limit);
      }
      return Promise.reject(new Error('no dataset selected'));
    },
    cacheKey: useWorkingView
      ? `session:${session?.sessionId ?? ''}:${sessionState?.viewSha256 ?? ''}`
      : `version:${dataset?.id ?? ''}:${versionNumber}`,
  };

  const makeRun =
    (procedure: 'freq' | 'tables' | 'means') =>
    async (options: FreqOptions | TablesOptions | MeansOptions) => {
      if (dataset === undefined) return;
      const run = useWorkingView
        ? await dataApi.runSessionProcedure(session.sessionId, procedure, options)
        : procedure === 'freq'
          ? await dataApi.runFreq(project, dataset.id, versionNumber, options as FreqOptions)
          : procedure === 'means'
            ? await dataApi.runMeans(project, dataset.id, versionNumber, options as MeansOptions)
            : await dataApi.runTables(project, dataset.id, versionNumber, options as TablesOptions);
      appendProgram(run.command);
      onRan(run);
    };

  const cleaningProps = { apply: applyCleaning };

  return (
    <div className={styles.page}>
      <h1>{t.analysis.title}</h1>
      <div className={styles.actions}>
        <Link to="/p/$project" params={{ project }}>
          {t.analysis.backToProject}
        </Link>
      </div>
      {datasets.data !== undefined && analysable.length === 0 ? (
        <EmptyState message={t.analysis.emptyDatasets}>
          <Link to="/p/$project/import" params={{ project }}>
            {t.project.importData}
          </Link>
        </EmptyState>
      ) : (
        <div className={analysisStyles.workspace}>
          <section className={analysisStyles.controls} aria-label={t.analysis.controls}>
            <DatasetPicker
              datasets={analysable}
              versions={versions.data ?? []}
              datasetId={dataset?.id ?? null}
              version={versionNumber === 0 ? null : versionNumber}
              onDataset={(id) => {
                setDatasetId(id);
                setVersion(null);
              }}
              onVersion={setVersion}
              busy={sessionBusy}
            />
            <ProcedureMenu
              disabled={dataset === undefined || versionNumber === 0}
              cleaningDisabled={session === null}
              onChoose={(key) => setDialog(key as DialogKind)}
            />
            {sessionError !== null && <p role="alert">{sessionError}</p>}
          </section>
          <section className={analysisStyles.sessionArea} aria-label="Program and output">
            <div className={analysisStyles.workspaceTop}>
              {sessionState !== null && (
                <WorkingViewBar
                  state={sessionState}
                  rowCount={rowCount}
                  busy={sessionBusy}
                  onUndo={() => void undoLast()}
                  onWrite={() => void writeWorkingView()}
                  onClose={() => void closeWorkingView()}
                />
              )}
              {writeStatus !== '' && <p role="status">{writeStatus}</p>}
            </div>
            <div className={analysisStyles.editorColumn}>
              <ProgramEditor
                text={programText}
                onTextChange={setProgramText}
                projectId={project}
                disabled={session === null || sessionBusy}
                onRun={runProgramText}
              />
            </div>
            <div className={analysisStyles.outputColumn}>
              <OutputLog
                runs={runs.data}
                datasetName={(id) => nameOf.get(id) ?? id}
                announce={announce}
                onRunAdded={onRan}
              />
            </div>
          </section>
        </div>
      )}
      {dataset !== undefined && (
        <>
          <FreqDialog
            open={dialog === 'freq'}
            onOpenChange={(open) => !open && setDialog(null)}
            source={procedureSource}
            run={makeRun('freq')}
          />
          <TablesDialog
            open={dialog === 'tables'}
            onOpenChange={(open) => !open && setDialog(null)}
            source={procedureSource}
            run={makeRun('tables')}
          />
          <MeansDialog
            open={dialog === 'means'}
            onOpenChange={(open) => !open && setDialog(null)}
            source={procedureSource}
            run={makeRun('means')}
          />
          <RegressionDialog
            open={dialog === 'regress'}
            onOpenChange={(open) => !open && setDialog(null)}
            procedure="regress"
            source={procedureSource}
            run={runRegressionCommand}
          />
          <RegressionDialog
            open={dialog === 'logistic'}
            onOpenChange={(open) => !open && setDialog(null)}
            procedure="logistic"
            source={procedureSource}
            run={runRegressionCommand}
          />
          <SelectDialog open={dialog === 'select'} onOpenChange={(open) => !open && setDialog(null)} {...cleaningProps} />
          <SortDialog open={dialog === 'sort'} onOpenChange={(open) => !open && setDialog(null)} {...cleaningProps} />
          <DefineDialog open={dialog === 'define'} onOpenChange={(open) => !open && setDialog(null)} {...cleaningProps} />
          <AssignDialog open={dialog === 'assign'} onOpenChange={(open) => !open && setDialog(null)} {...cleaningProps} />
          <RecodeDialog open={dialog === 'recode'} onOpenChange={(open) => !open && setDialog(null)} {...cleaningProps} />
          <MergeDialog open={dialog === 'merge'} onOpenChange={(open) => !open && setDialog(null)} {...cleaningProps} />
          <RelateDialog open={dialog === 'relate'} onOpenChange={(open) => !open && setDialog(null)} {...cleaningProps} />
          <DeleteDialog open={dialog === 'delete'} onOpenChange={(open) => !open && setDialog(null)} {...cleaningProps} />
        </>
      )}
    </div>
  );
}
