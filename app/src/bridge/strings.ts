// English copy for the collection-bridge Connect flow (v1.2 Task 17b).
// Kept out of ui/strings.ts by the v1.2 global UI rule: bridge copy
// lives in app/src/bridge/strings.ts.
export const bridgeT = {
  title: 'Connect a collection source',
  intro:
    'Import records from KoboToolbox, ODK Central or REDCap. Nothing is written until you confirm the import report.',
  sourceLabel: 'Collection source',
  platforms: {
    kobo: 'KoboToolbox',
    odk: 'ODK Central',
    redcap: 'REDCap',
  },
  methodLabel: 'Import method',
  fileMethod: 'Export files',
  apiMethod: 'Server connection',
  browserFileOnly:
    'The browser app reads export files only. Use the desktop app for server connections.',
  targetLabel: 'Import into',
  newDataset: 'New dataset',
  updateDataset: (name: string, version: number) => `Update ${name} (v${version})`,
  formFile: 'Choose form or dictionary',
  exportFile: 'Choose data export',
  formFileChosen: (name: string) => `Form or dictionary: ${name}`,
  exportFileChosen: (name: string) => `Data export: ${name}`,
  readFiles: 'Read export files',
  readingFiles: 'Reading export files…',
  missingFiles: 'Choose both the form or dictionary and the data export.',
  serverUrl: 'Server URL',
  account: 'Account',
  secretLabel: (platform: 'kobo' | 'odk' | 'redcap') =>
    platform === 'odk' ? 'Password' : 'API token',
  remember: 'Remember this secret on this computer',
  secretHelp: 'Leave blank to use a secret already saved for this server and account.',
  rememberHelp:
    'Remembered secrets use the operating system keychain. Otherwise they stay in memory only for this session.',
  listForms: 'List forms',
  listingForms: 'Listing forms…',
  forget: 'Forget saved credentials',
  forgotten: 'Saved credentials forgotten.',
  formsLabel: 'Forms',
  projectLabel: (projectId: string) => `Project ${projectId}`,
  noForms: 'No forms are available for that account.',
  missingSource: 'Enter the server URL and account before forgetting credentials.',
  pullForm: 'Pull form',
  pullingForm: 'Pulling form…',
  reportTitle: 'Import report',
  reportIntro:
    'Review the mapped datasets, links, field outcomes and choice labels before writing.',
  datasetsCaption: 'Datasets to import',
  datasetColumn: 'Dataset',
  rowsColumn: 'Rows',
  rowChangesColumn: 'Row changes',
  schemaColumn: 'Schema changes',
  hashColumn: 'Content hash',
  linksCaption: 'Linked datasets',
  parentColumn: 'Parent',
  childColumn: 'Child',
  parentKeyColumn: 'Parent key',
  childKeyColumn: 'Child key',
  linkKindColumn: 'Kind',
  entriesCaption: 'Import report entries',
  noEntries: 'Every field mapped without a report entry.',
  kindColumn: 'Kind',
  itemColumn: 'Item',
  messageColumn: 'Message',
  columnsCaption: 'Column mapping',
  tableColumn: 'Table',
  columnColumn: 'Column',
  actionColumn: 'Action',
  targetColumn: 'Target',
  valueLabelsCaption: 'Choice labels',
  fieldColumn: 'Field',
  codeColumn: 'Code',
  labelColumn: 'Label',
  diffCaption: 'Re-pull changes',
  statusColumn: 'Status',
  addedCount: (n: number) => `${n} added`,
  removedCount: (n: number) => `${n} removed`,
  changedCount: (n: number) => `${n} changed`,
  addedColumns: (columns: string[]) => `Added columns: ${columns.join(', ')}`,
  removedColumns: (columns: string[]) => `Removed columns: ${columns.join(', ')}`,
  typeChanges: (changes: { column: string; from: string; to: string }[]) =>
    `Type changes: ${changes.map((c) => `${c.column} ${c.from} → ${c.to}`).join(', ')}`,
  unchanged: 'The source matches the current data; no new version will be created.',
  sampleDatasetTitle: (name: string) => `Sample changes in ${name}`,
  schemaNeedsAcceptance: 'Schema changes need your acceptance before importing.',
  acceptSchema: 'I accept the schema changes',
  import: 'Import',
  importing: 'Importing…',
  cancelImport: 'Cancel import',
  doneTitle: 'Bridge import complete',
  versionsWritten: (n: number) =>
    n === 1 ? '1 dataset version written.' : `${n} dataset versions written.`,
  doneNoVersion: 'The source matched the current data; no new version was created.',
  doneMetadataOnly: 'No dataset versions were written; the bridge report was updated.',
  viewDataset: 'View dataset',
  backToProject: 'Back to project',
  startOver: 'Start over',
  errors: {
    bridge_auth: 'No saved credential exists, or the source rejected those credentials.',
    bridge_not_found: 'The source or form was not found.',
    bridge_rate_limited: 'The source is rate limiting requests. Try again later.',
    bridge_network: 'The source could not be reached over a trusted connection.',
    xlsform_invalid: 'The XLSForm or Kobo/ODK export is not valid.',
    redcap_dictionary_invalid: 'The REDCap dictionary or export is not valid.',
    reimport_source_mismatch: 'That export does not match the dataset chosen for refresh.',
    invalid_settings: 'The bridge files or import settings are not valid.',
    duplicate_key: 'The export has duplicate record keys.',
    missing_key: 'The export is missing record keys.',
    schema_change_unaccepted: 'The export changes the dataset schema; accept it to continue.',
    cancelled: 'The import was cancelled; nothing was written.',
    internal_error: 'The bridge import could not be completed.',
  },
} as const;

/** Stable user-facing bridge error copy. The renderer deliberately
 *  never displays a raw IPC error message: even a defective backend
 *  error cannot echo a token or password into the interface. */
export function bridgeErrorText(error: unknown): string {
  const record = error as { code?: unknown; detail?: unknown; message?: unknown } | null;
  const text = [
    typeof record?.code === 'string' ? record.code : '',
    typeof record?.detail === 'string' ? record.detail : '',
    error instanceof Error ? error.message : typeof error === 'string' ? error : '',
  ].join('\n');
  for (const [code, copy] of Object.entries(bridgeT.errors)) {
    if (text.includes(code)) return copy;
  }
  return bridgeT.errors.internal_error;
}
