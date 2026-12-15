// First-install update-prompt regression tests (v1.2 Task 23): a
// waiting service worker is an update only when the registration also
// has an active worker. Workbox reports the first install through the
// same `waiting` path, so the update callback must apply that rule too.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from './strings';

type Listener = (event: { isUpdate?: boolean }) => void;

interface FakeWorkbox {
  readonly listeners: Map<string, Listener[]>;
  registerCalls: number;
  messageSkipWaitingCalls: number;
  addEventListener: (type: string, listener: Listener) => void;
  emit: (type: string, event?: { isUpdate?: boolean }) => void;
  register: () => Promise<ServiceWorkerRegistration | undefined>;
  messageSkipWaiting: () => void;
}

const workbox = vi.hoisted(() => ({
  instances: [] as FakeWorkbox[],
  registration: undefined as ServiceWorkerRegistration | undefined,
}));

vi.mock('workbox-window', () => ({
  Workbox: class implements FakeWorkbox {
    readonly listeners = new Map<string, Listener[]>();
    registerCalls = 0;
    messageSkipWaitingCalls = 0;

    constructor(
      readonly scriptURL: string,
      readonly options: unknown,
    ) {
      workbox.instances.push(this);
    }

    addEventListener(type: string, listener: Listener) {
      const listeners = this.listeners.get(type) ?? [];
      listeners.push(listener);
      this.listeners.set(type, listeners);
    }

    emit(type: string, event: { isUpdate?: boolean } = {}) {
      for (const listener of this.listeners.get(type) ?? []) listener(event);
    }

    register() {
      this.registerCalls += 1;
      return Promise.resolve(workbox.registration);
    }

    messageSkipWaiting() {
      this.messageSkipWaitingCalls += 1;
    }
  },
}));

interface RegistrationState {
  active: ServiceWorker | null;
  installing: ServiceWorker | null;
  waiting: ServiceWorker | null;
}

function worker(state = 'installed'): ServiceWorker {
  return { state } as ServiceWorker;
}

function registration(state: RegistrationState): ServiceWorkerRegistration {
  return state as unknown as ServiceWorkerRegistration;
}

async function renderPrompt(state: RegistrationState): Promise<FakeWorkbox> {
  workbox.registration = registration(state);
  const { UpdatePrompt } = await import('./UpdatePrompt');
  render(<UpdatePrompt />);
  await waitFor(() => expect(workbox.instances).toHaveLength(1));
  // Flush the registration promise and its registration-state fallback.
  await act(async () => {});
  return workbox.instances[0]!;
}

describe('UpdatePrompt', () => {
  beforeEach(() => {
    workbox.instances = [];
    workbox.registration = undefined;
    vi.stubEnv('PROD', true);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { addEventListener: vi.fn() },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    Reflect.deleteProperty(navigator, 'serviceWorker');
    workbox.instances = [];
    workbox.registration = undefined;
  });

  it('first_install_waiting_does_not_prompt', async () => {
    const wb = await renderPrompt({
      active: null,
      installing: null,
      waiting: worker(),
    });

    await act(async () => {
      wb.emit('waiting');
    });

    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(screen.queryByText(t.update.available)).toBeNull();
  });

  it('real_update_still_prompts', async () => {
    const state: RegistrationState = {
      active: worker('activated'),
      installing: null,
      waiting: null,
    };
    const wb = await renderPrompt(state);

    state.waiting = worker();
    await act(async () => {
      wb.emit('waiting');
    });

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText(t.update.available)).toBeTruthy();
  });
});
