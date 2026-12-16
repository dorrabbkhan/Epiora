// Connect source picker (v1.2 Task 17b, spec §7): platform, file/API
// method and — when the project already has bridge imports — the
// refresh target. The desktop API form is presentational too; state
// and all IPC stay in ConnectFlow.
import type { FormEvent, RefObject } from 'react';
import {
  Button,
  Checkbox,
  FileTrigger,
  Input,
  Label,
  Radio,
  RadioGroup,
  TextField,
} from '../ui/components';
import type { BridgePlatform, DatasetInfo } from '../worker/api';
import type { FormRef } from './bridge-client';
import { formKey } from './form-key';
import { bridgeT } from './strings';
import styles from '../ui/screens/import/import.module.css';

export type ConnectMethod = 'file' | 'api';
export type ConnectBusy = 'files' | 'connect' | 'pull' | 'forget' | 'import' | null;

export interface SourceSelection {
  platform: BridgePlatform;
  method: ConnectMethod;
  targetDatasetId: string | null;
}

export interface BridgeTargetChoice {
  id: string;
  name: string;
  currentVersion: number;
}

interface StoredBridgeSettingsShape {
  source?: string;
  platform?: string;
  dataset?: string;
  rootDataset?: string;
}

/** Existing root datasets for one bridge platform. Child members share
 *  the same bridge settings shape, so only rows whose dataset name is
 *  the stored root name are refresh targets. */
export function bridgeTargets(
  datasets: DatasetInfo[],
  platform: BridgePlatform,
): BridgeTargetChoice[] {
  return datasets
    .filter((dataset) => {
      const settings = dataset.settings as unknown as StoredBridgeSettingsShape | null;
      return (
        settings?.source === 'bridge' &&
        settings.platform === platform &&
        settings.dataset === settings.rootDataset
      );
    })
    .map((dataset) => ({
      id: dataset.id,
      name: dataset.name,
      currentVersion: dataset.currentVersion,
    }));
}

const PLATFORMS: { id: BridgePlatform; label: string }[] = [
  { id: 'kobo', label: bridgeT.platforms.kobo },
  { id: 'odk', label: bridgeT.platforms.odk },
  { id: 'redcap', label: bridgeT.platforms.redcap },
];

export function SourcePicker({
  selection,
  targets,
  desktop,
  busy,
  onChange,
}: {
  selection: SourceSelection;
  targets: BridgeTargetChoice[];
  desktop: boolean;
  busy: boolean;
  onChange: (selection: SourceSelection) => void;
}) {
  return (
    <section className={styles.section} aria-busy={busy}>
      <h2>{bridgeT.title}</h2>
      <p>{bridgeT.intro}</p>
      <RadioGroup
        value={selection.platform}
        onChange={(platform) =>
          onChange({
            ...selection,
            platform: platform as BridgePlatform,
            // A refresh target belongs to one platform; carrying it
            // across a platform switch would be a certain mismatch.
            targetDatasetId: null,
          })
        }
        isDisabled={busy}
      >
        <Label>{bridgeT.sourceLabel}</Label>
        {PLATFORMS.map((platform) => (
          <Radio key={platform.id} value={platform.id}>
            {platform.label}
          </Radio>
        ))}
      </RadioGroup>
      <RadioGroup
        value={selection.method}
        onChange={(method) =>
          onChange({ ...selection, method: method as ConnectMethod })
        }
        isDisabled={busy}
      >
        <Label>{bridgeT.methodLabel}</Label>
        <Radio value="file">{bridgeT.fileMethod}</Radio>
        {desktop && <Radio value="api">{bridgeT.apiMethod}</Radio>}
      </RadioGroup>
      {!desktop && <p>{bridgeT.browserFileOnly}</p>}
      {targets.length > 0 && (
        <RadioGroup
          value={selection.targetDatasetId ?? 'new'}
          onChange={(target) =>
            onChange({
              ...selection,
              targetDatasetId: target === 'new' ? null : target,
            })
          }
          isDisabled={busy}
        >
          <Label>{bridgeT.targetLabel}</Label>
          <Radio value="new">{bridgeT.newDataset}</Radio>
          {targets.map((target) => (
            <Radio key={target.id} value={target.id}>
              {bridgeT.updateDataset(target.name, target.currentVersion)}
            </Radio>
          ))}
        </RadioGroup>
      )}
    </section>
  );
}

export function FilePick({
  formFile,
  exportFile,
  busy,
  onFormFile,
  onExportFile,
  onRead,
}: {
  formFile: File | null;
  exportFile: File | null;
  busy: ConnectBusy;
  onFormFile: (file: File | null) => void;
  onExportFile: (file: File | null) => void;
  onRead: () => void;
}) {
  return (
    <section className={styles.form}>
      <div>
        <FileTrigger onSelect={(files) => onFormFile(files?.item(0) ?? null)}>
          <Button isDisabled={busy !== null}>{bridgeT.formFile}</Button>
        </FileTrigger>
        {formFile !== null && <p>{bridgeT.formFileChosen(formFile.name)}</p>}
      </div>
      <div>
        <FileTrigger onSelect={(files) => onExportFile(files?.item(0) ?? null)}>
          <Button isDisabled={busy !== null}>{bridgeT.exportFile}</Button>
        </FileTrigger>
        {exportFile !== null && <p>{bridgeT.exportFileChosen(exportFile.name)}</p>}
      </div>
      <div className={styles.actions}>
        <Button onPress={onRead} isDisabled={busy !== null}>
          {busy === 'files' ? bridgeT.readingFiles : bridgeT.readFiles}
        </Button>
      </div>
    </section>
  );
}

function formOptionLabel(platform: BridgePlatform, form: FormRef): string {
  const versioned = form.version == null || form.version === ''
    ? form.name
    : `${form.name} (${form.version})`;
  if (platform !== 'odk' || form.project_id == null) return versioned;
  return `${versioned} — ${bridgeT.projectLabel(form.project_id)}`;
}

export function ApiConnect({
  platform,
  secret,
  remember,
  forms,
  selectedForm,
  busy,
  formRef,
  onSourceEdit,
  onSecretChange,
  onRememberChange,
  onConnect,
  onSelectForm,
  onPull,
  onForget,
}: {
  platform: BridgePlatform;
  secret: string;
  remember: boolean;
  forms: FormRef[];
  selectedForm: string | null;
  busy: ConnectBusy;
  formRef: RefObject<HTMLFormElement | null>;
  onSourceEdit: () => void;
  onSecretChange: (secret: string) => void;
  onRememberChange: (remember: boolean) => void;
  onConnect: (event: FormEvent<HTMLFormElement>) => void;
  onSelectForm: (formId: string) => void;
  onPull: () => void;
  onForget: () => void;
}) {
  return (
    <>
      <form ref={formRef} className={styles.form} onSubmit={onConnect}>
        <TextField name="server" type="url" isRequired isDisabled={busy !== null}>
          <Label>{bridgeT.serverUrl}</Label>
          <Input autoComplete="url" onChange={onSourceEdit} />
        </TextField>
        <TextField name="account" isRequired isDisabled={busy !== null}>
          <Label>{bridgeT.account}</Label>
          <Input autoComplete="username" onChange={onSourceEdit} />
        </TextField>
        <TextField name="secret" type="password" isDisabled={busy !== null}>
          <Label>{bridgeT.secretLabel(platform)}</Label>
          <Input
            autoComplete="current-password"
            value={secret}
            onChange={(event) => onSecretChange(event.currentTarget.value)}
          />
        </TextField>
        <p>{bridgeT.secretHelp}</p>
        <Checkbox
          isSelected={remember}
          onChange={onRememberChange}
          isDisabled={busy !== null}
        >
          {bridgeT.remember}
        </Checkbox>
        <p>{bridgeT.rememberHelp}</p>
        <div className={styles.actions}>
          <Button type="submit" isDisabled={busy !== null}>
            {busy === 'connect' ? bridgeT.listingForms : bridgeT.listForms}
          </Button>
          <Button type="button" onPress={onForget} isDisabled={busy !== null}>
            {bridgeT.forget}
          </Button>
        </div>
      </form>
      {forms.length > 0 && (
        <section className={styles.section}>
          <RadioGroup value={selectedForm ?? ''} onChange={onSelectForm} isDisabled={busy !== null}>
            <Label>{bridgeT.formsLabel}</Label>
            {forms.map((form) => {
              const key = formKey(form);
              return (
                <Radio key={key} value={key}>
                  {formOptionLabel(platform, form)}
                </Radio>
              );
            })}
          </RadioGroup>
          <div className={styles.actions}>
            <Button onPress={onPull} isDisabled={busy !== null || selectedForm === null}>
              {busy === 'pull' ? bridgeT.pullingForm : bridgeT.pullForm}
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
