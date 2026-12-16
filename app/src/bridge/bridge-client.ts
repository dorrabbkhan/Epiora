// Desktop collection-bridge IPC client (v1.2 Task 17a, spec §6.3).
// `BridgeSource` never carries a secret: the secret crosses IPC once in
// `bridgeSetSecret`; list/pull re-read it only inside Rust's TokenStore.
// This module neither logs nor serialises the secret it is handed.

import { invoke } from '@tauri-apps/api/core';
import type { BridgeFileInput } from '../worker/api';

export type BridgePlatform = 'kobo' | 'odk' | 'redcap';

export interface BridgeSource {
  platform: BridgePlatform;
  base_url: string;
  account: string;
  remember: boolean;
}

export interface FormRef {
  id: string;
  name: string;
  project_id: string | null;
  version: string | null;
}

export interface PulledExport {
  form_name: string;
  form_bytes: number[];
  export_name: string;
  export_bytes: number[];
  row_count: number;
}

export interface BridgeErrorShape {
  code: 'bridge_auth' | 'bridge_not_found' | 'bridge_rate_limited' | 'bridge_network';
  message: string;
}

type SourceInput = Omit<BridgeSource, 'remember'> & { remember?: boolean };

/** The spec's per-platform remember default: ODK passwords are session
 *  memory unless explicitly remembered; Kobo/REDCap tokens default to
 *  the OS keychain. */
export function normaliseSource(input: SourceInput): BridgeSource {
  return {
    ...input,
    remember: input.remember ?? input.platform !== 'odk',
  };
}

/** Stores `secret` through the Rust TokenStore. The return is void by
 *  design: no IPC path echoes the secret back into the renderer. */
export async function bridgeSetSecret(source: SourceInput, secret: string): Promise<void> {
  await invoke('bridge_set_secret', { source: normaliseSource(source), secret });
}

/** Clears both the OS-keychain and process-memory copies of the
 *  source's secret. The visible Connect forget action uses this; no
 *  secret or key material crosses this IPC call. */
export async function bridgeForget(source: SourceInput): Promise<void> {
  await invoke('bridge_forget', { source: normaliseSource(source) });
}

/** Lists the source's forms using only the Rust-side stored secret. */
export async function bridgeListForms(source: SourceInput): Promise<FormRef[]> {
  return invoke<FormRef[]>('bridge_list_forms', { source: normaliseSource(source) });
}

/** Pulls one form's metadata and export bytes using only the Rust-side
 *  stored secret. Tauri serialises `Vec<u8>` as number arrays; the
 *  worker input conversion is `pulledExportInput`. */
export async function bridgePull(source: SourceInput, form: FormRef): Promise<PulledExport> {
  return invoke<PulledExport>('bridge_pull', { source: normaliseSource(source), form });
}

/** Converts a desktop pull into the byte-oriented input the browser
 *  worker's bridge mapper consumes. */
export function pulledExportInput(platform: BridgePlatform, pulled: PulledExport): BridgeFileInput {
  return {
    platform,
    formName: pulled.form_name,
    formBytes: new Uint8Array(pulled.form_bytes),
    exportName: pulled.export_name,
    exportBytes: new Uint8Array(pulled.export_bytes),
  };
}
