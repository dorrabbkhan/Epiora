// Desktop collection-bridge IPC hygiene (v1.2 Task 17a): the secret is
// an argument to `bridge_set_secret` only, is never part of list/pull
// bodies or a return value, and byte arrays are converted exactly once
// for the worker mapper.

import { describe, expect, it, vi } from 'vitest';
import {
  bridgeForget,
  bridgeListForms,
  bridgePull,
  bridgeSetSecret,
  normaliseSource,
  pulledExportInput,
  type PulledExport,
} from './bridge-client';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

describe('bridge client', () => {
  it('bridge_set_secret_crosses_ipc_once_and_is_not_returned', async () => {
    invoke.mockReset();
    invoke.mockResolvedValue(null);
    const source = normaliseSource({
      platform: 'kobo',
      base_url: 'https://kobo.example',
      account: 'analyst',
    });
    const secret = 'secret-crosses-ipc-once';
    const result = await bridgeSetSecret(source, secret);
    expect(result).toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('bridge_set_secret', { source, secret });
    expect(JSON.stringify(result ?? {})).not.toContain(secret);
  });

  it('bridge_forget_carries_no_secret', async () => {
    invoke.mockReset();
    invoke.mockResolvedValue(null);
    const source = normaliseSource({
      platform: 'odk',
      base_url: 'https://odk.example',
      account: 'analyst',
      remember: true,
    });
    await bridgeForget(source);
    expect(invoke).toHaveBeenCalledWith('bridge_forget', { source });
    expect(JSON.stringify(invoke.mock.calls)).not.toContain('secret-crosses-ipc-once');
  });

  it('remember_defaults_follow_the_platform_rule', () => {
    expect(normaliseSource({ platform: 'odk', base_url: 'https://odk.example', account: 'a' }).remember).toBe(false);
    expect(normaliseSource({ platform: 'kobo', base_url: 'https://kobo.example', account: 'a' }).remember).toBe(true);
    expect(normaliseSource({ platform: 'redcap', base_url: 'https://redcap.example', account: 'a' }).remember).toBe(true);
  });

  it('list_and_pull_never_carry_the_secret', async () => {
    invoke.mockReset();
    invoke.mockImplementation(async (command: string) => {
      if (command === 'bridge_list_forms') return [{ id: 'f1', name: 'Form', project_id: null, version: null }];
      return {
        form_name: 'form.xlsx',
        form_bytes: [1, 2],
        export_name: 'export.xlsx',
        export_bytes: [3, 4],
        row_count: 2,
      } satisfies PulledExport;
    });
    const source = normaliseSource({
      platform: 'redcap',
      base_url: 'https://redcap.example',
      account: 'analyst',
      remember: false,
    });
    const forms = await bridgeListForms(source);
    const pulled = await bridgePull(source, forms[0]!);
    for (const call of invoke.mock.calls) {
      expect(JSON.stringify(call[1])).not.toContain('secret');
    }
    expect(pulledExportInput('redcap', pulled)).toEqual({
      platform: 'redcap',
      formName: 'form.xlsx',
      formBytes: new Uint8Array([1, 2]),
      exportName: 'export.xlsx',
      exportBytes: new Uint8Array([3, 4]),
    });
  });
});
