// Collection-bridge Connect flow (v1.2 Task 17b, spec §6.3/§7).
// Composition rule: file imports and desktop pulls both become the same
// BridgeFileInput; inspection stores only metadata in React, re-pull
// diffs carry bounded samples rather than rows, and a commit consumes
// the worker preview atomically. A desktop secret crosses IPC once
// through bridge_set_secret; it is cleared from React state on submit.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { dataApi } from '../worker/client';
import type {
  BridgeCommitResult,
  BridgeDiff,
  BridgeFileInput,
  BridgeInspection,
  DatasetInfo,
  ImportProgress,
} from '../worker/api';
import type { BridgeSource, FormRef } from './bridge-client';
import { formKey } from './form-key';
import { ImportDone, ImportReportView, ImportReviewActions } from './ImportReportView';
import {
  ApiConnect,
  bridgeTargets,
  FilePick,
  SourcePicker,
  type ConnectBusy,
  type SourceSelection,
} from './SourcePicker';
import { bridgeErrorText, bridgeT } from './strings';

function inDesktopShell(): boolean {
  return typeof window !== 'undefined' && window.__TAURI_INTERNALS__ !== undefined;
}

function hasSchemaChanges(diff: BridgeDiff | null): boolean {
  return (diff?.datasets ?? []).some(
    (dataset) =>
      dataset.schema.added_columns.length > 0 ||
      dataset.schema.removed_columns.length > 0 ||
      dataset.schema.type_changes.length > 0,
  );
}

function formField(form: HTMLFormElement, name: string): string {
  const value = new FormData(form).get(name);
  return typeof value === 'string' ? value.trim() : '';
}

export function ConnectFlow({
  projectId,
  datasets,
  desktop,
  onCommitted,
}: {
  projectId: string;
  datasets: DatasetInfo[];
  desktop?: boolean;
  onCommitted?: (result: BridgeCommitResult) => void;
}) {
  const isDesktop = desktop ?? inDesktopShell();
  const [selection, setSelection] = useState<SourceSelection>({
    platform: 'kobo',
    method: 'file',
    targetDatasetId: null,
  });
  const [remember, setRemember] = useState(true);
  const [secret, setSecret] = useState('');
  const [formFile, setFormFile] = useState<File | null>(null);
  const [exportFile, setExportFile] = useState<File | null>(null);
  const [apiSource, setApiSource] = useState<BridgeSource | null>(null);
  const [forms, setForms] = useState<FormRef[]>([]);
  const [selectedForm, setSelectedForm] = useState<string | null>(null);
  const [inspection, setInspection] = useState<BridgeInspection | null>(null);
  const [diff, setDiff] = useState<BridgeDiff | null>(null);
  const [acceptSchema, setAcceptSchema] = useState(false);
  const [result, setResult] = useState<BridgeCommitResult | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [busy, setBusy] = useState<ConnectBusy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const targets = useMemo(
    () => bridgeTargets(datasets, selection.platform),
    [datasets, selection.platform],
  );

  const apiFormRef = useRef<HTMLFormElement | null>(null);
  const mountedRef = useRef(true);
  const previewRef = useRef<{ id: string; committing: boolean } | null>(null);
  useEffect(() => {
    previewRef.current = inspection === null
      ? null
      : { id: inspection.previewId, committing: busy === 'import' };
  }, [inspection, busy]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const preview = previewRef.current;
      if (preview === null) return;
      if (preview.committing) void dataApi.cancelImport(preview.id).catch(() => {});
      else void dataApi.discardBridgePreview(preview.id).catch(() => {});
    };
  }, []);

  const updateSelection = useCallback(
    (next: SourceSelection) => {
      if (next.platform !== selection.platform) setRemember(next.platform !== 'odk');
      setSelection(next);
      // Never carry credentials or a form list across source/method
      // changes; an unsubmitted secret is cleared here rather than left
      // idle in component state.
      const sourceChanged =
        next.platform !== selection.platform || next.method !== selection.method;
      if (sourceChanged) setSecret('');
      if (next.platform !== selection.platform) {
        setFormFile(null);
        setExportFile(null);
      }
      if (sourceChanged) {
        setApiSource(null);
        setForms([]);
        setSelectedForm(null);
      }
      setError(null);
      setNotice(null);
    },
    [selection.method, selection.platform],
  );

  const inspect = useCallback(
    async (input: BridgeFileInput) => {
      const inspected = await dataApi.inspectBridge(input);
      let nextDiff: BridgeDiff | null = null;
      if (selection.targetDatasetId !== null) {
        try {
          nextDiff = await dataApi.diffBridge(inspected.previewId, selection.targetDatasetId);
        } catch (e) {
          await dataApi.discardBridgePreview(inspected.previewId).catch(() => {});
          throw e;
        }
      }
      if (!mountedRef.current) {
        await dataApi.discardBridgePreview(inspected.previewId).catch(() => {});
        return;
      }
      setDiff(nextDiff);
      setInspection(inspected);
      setResult(null);
      setAcceptSchema(false);
    },
    [selection.targetDatasetId],
  );

  const readFiles = useCallback(async () => {
    setNotice(null);
    if (formFile === null || exportFile === null) {
      setError(bridgeT.missingFiles);
      return;
    }
    setBusy('files');
    setError(null);
    try {
      const [formBytes, exportBytes] = await Promise.all([
        formFile.arrayBuffer().then((bytes) => new Uint8Array(bytes)),
        exportFile.arrayBuffer().then((bytes) => new Uint8Array(bytes)),
      ]);
      await inspect({
        platform: selection.platform,
        formName: formFile.name,
        formBytes,
        exportName: exportFile.name,
        exportBytes,
      });
    } catch (e) {
      setError(bridgeErrorText(e));
    } finally {
      setBusy(null);
    }
  }, [exportFile, formFile, inspect, selection.platform]);

  const connect = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      let secretValue = secret;
      setSecret('');
      const source: BridgeSource = {
        platform: selection.platform,
        base_url: formField(form, 'server'),
        account: formField(form, 'account'),
        remember,
      };
      setBusy('connect');
      setError(null);
      setNotice(null);
      try {
        const client = await import('./bridge-client');
        if (secretValue !== '') {
          try {
            await client.bridgeSetSecret(source, secretValue);
          } finally {
            secretValue = '';
          }
        }
        const listed = await client.bridgeListForms(source);
        setApiSource(source);
        setForms(listed);
        setSelectedForm(listed[0] === undefined ? null : formKey(listed[0]));
        if (listed.length === 0) setNotice(bridgeT.noForms);
      } catch (e) {
        setError(bridgeErrorText(e));
      } finally {
        setBusy(null);
      }
    },
    [remember, secret, selection.platform],
  );

  const forget = useCallback(async () => {
    const form = apiFormRef.current;
    const source = apiSource ?? (form === null
      ? null
      : {
          platform: selection.platform,
          base_url: formField(form, 'server'),
          account: formField(form, 'account'),
          remember,
        });
    if (source === null) return;
    if (source.base_url === '' || source.account === '') {
      setError(bridgeT.missingSource);
      return;
    }
    setBusy('forget');
    setError(null);
    setNotice(null);
    try {
      const client = await import('./bridge-client');
      await client.bridgeForget(source);
      setForms([]);
      setSelectedForm(null);
      setApiSource(null);
      setNotice(bridgeT.forgotten);
    } catch (e) {
      setError(bridgeErrorText(e));
    } finally {
      setBusy(null);
    }
  }, [apiSource, remember, selection.platform]);

  const pullSelected = useCallback(async () => {
    if (apiSource === null || selectedForm === null) return;
    const form = forms.find((candidate) => formKey(candidate) === selectedForm);
    if (form === undefined) return;
    setBusy('pull');
    setError(null);
    setNotice(null);
    try {
      const client = await import('./bridge-client');
      const pulled = await client.bridgePull(apiSource, form);
      await inspect(client.pulledExportInput(apiSource.platform, pulled));
    } catch (e) {
      setError(bridgeErrorText(e));
    } finally {
      setBusy(null);
    }
  }, [apiSource, forms, inspect, selectedForm]);

  const schemaChanges = hasSchemaChanges(diff);
  const commit = useCallback(async () => {
    if (inspection === null) return;
    setBusy('import');
    setError(null);
    setProgress(null);
    try {
      const target = selection.targetDatasetId === null
        ? { projectId }
        : { datasetId: selection.targetDatasetId };
      const committed = await dataApi.commitBridge(
        inspection.previewId,
        target,
        acceptSchema,
        setProgress,
      );
      setResult(committed);
      setInspection(null);
      setDiff(null);
      onCommitted?.(committed);
    } catch (e) {
      setError(bridgeErrorText(e));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }, [acceptSchema, inspection, onCommitted, projectId, selection.targetDatasetId]);

  const startOver = useCallback(() => {
    const preview = previewRef.current;
    if (preview !== null && result === null) {
      void dataApi.discardBridgePreview(preview.id).catch(() => {});
    }
    setInspection(null);
    setDiff(null);
    setResult(null);
    setAcceptSchema(false);
    setProgress(null);
    setError(null);
    setNotice(null);
  }, [result]);

  if (result !== null) {
    return <ImportDone projectId={projectId} result={result} />;
  }

  if (inspection !== null) {
    return (
      <>
        <ImportReportView inspection={inspection} diff={diff} />
        <ImportReviewActions
          unchanged={diff?.unchanged === true}
          schemaChanges={schemaChanges}
          acceptSchema={acceptSchema}
          busy={busy}
          progress={progress}
          error={error}
          onAcceptSchema={setAcceptSchema}
          onCommit={() => void commit()}
          onCancel={() => void dataApi.cancelImport(inspection.previewId).catch(() => {})}
          onStartOver={startOver}
        />
      </>
    );
  }

  return (
    <>
      <SourcePicker
        selection={selection}
        targets={targets}
        desktop={isDesktop}
        busy={busy !== null}
        onChange={updateSelection}
      />
      {error !== null && (
        <div role="alert">
          <p>{error}</p>
        </div>
      )}
      {notice !== null && <p role="status">{notice}</p>}
      {selection.method === 'file' ? (
        <FilePick
          key={selection.platform}
          formFile={formFile}
          exportFile={exportFile}
          busy={busy}
          onFormFile={(file) => {
            setFormFile(file);
            setError(null);
          }}
          onExportFile={(file) => {
            setExportFile(file);
            setError(null);
          }}
          onRead={() => void readFiles()}
        />
      ) : (
        <ApiConnect
          key={selection.platform}
          platform={selection.platform}
          secret={secret}
          remember={remember}
          forms={forms}
          selectedForm={selectedForm}
          busy={busy}
          formRef={apiFormRef}
          onSourceEdit={() => {
            setApiSource(null);
            setForms([]);
            setSelectedForm(null);
          }}
          onSecretChange={setSecret}
          onRememberChange={setRemember}
          onConnect={(event) => void connect(event)}
          onSelectForm={setSelectedForm}
          onPull={() => void pullSelected()}
          onForget={() => void forget()}
        />
      )}
    </>
  );
}
