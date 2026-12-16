// Bridge-copy error hygiene tests (v1.2 Task 17b): stable codes select
// static copy, and even a defective backend message cannot echo a secret.
import { describe, expect, it } from 'vitest';
import { bridgeErrorText, bridgeT } from './strings';

describe('bridgeErrorText', () => {
  it('bridge_error_copy_is_stable_and_never_echoes_secret_material', () => {
    const secret = 'secret-token-never-displayed';

    expect(bridgeErrorText({ code: 'bridge_auth', message: `bad token ${secret}` })).toBe(
      bridgeT.errors.bridge_auth,
    );
    expect(bridgeErrorText({ detail: 'reimport_source_mismatch', message: secret })).toBe(
      bridgeT.errors.reimport_source_mismatch,
    );
    expect(bridgeErrorText(new Error(secret))).toBe(bridgeT.errors.internal_error);
    for (const error of [
      { code: 'bridge_auth', message: `bad token ${secret}` },
      { detail: 'reimport_source_mismatch', message: secret },
      new Error(secret),
    ]) {
      expect(bridgeErrorText(error)).not.toContain(secret);
    }
  });
});
