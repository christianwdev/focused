import { canBackfillWorkspace, recoverWorkspace, retainsWorkspace } from './syncWorkspace';
import { afterEach, describe, expect, it } from 'bun:test';
import type { AppState, SyncConfig } from '../../shared/types';
import {
  authenticateDesktop,
  logoutDesktop,
  pullRemoteState,
  pushRemoteState,
  stateCountersFingerprint,
  stateSyncFingerprint,
} from './syncClient';

const originalFetch = globalThis.fetch;

function stubFetch(handler: () => Promise<Response>) {
  const fn: typeof fetch = Object.assign(handler, {
    preconnect: () => {},
  });

  globalThis.fetch = fn;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function makeSampleState(): AppState {
  return {
    version: 2,
    projects: [{ id: '', name: 'Inbox', lists: [] }],
    selectedProjectId: '',
    lastActiveDate: '2026-06-15',
    tasks: [
      {
        id: 'task-1',
        title: 'Write property tests',
        tag: 'engineering',
        notes: '[ ] Rust\n[x] TS',
        completed: false,
        completedAt: null,
        pinned: true,
        daily: false,
        totalSeconds: 120,
        createdAt: '2026-06-15T10:00:00Z',
        order: 0,
      },
    ],
    sessions: [],
    dailyStats: {
      '2026-06-15': {
        date: '2026-06-15',
        workedSeconds: 120,
        sessionsCount: 1,
        blockedAttempts: 0,
        tasksCompleted: 0,
      },
    },
    timer: {
      running: true,
      mode: 'focus',
      activeTaskId: 'task-1',
      elapsedSeconds: 45,
      targetSeconds: 2700,
      sessionStartedAt: '2026-06-15T10:00:00Z',
      autoLockGuard: true,
    },
    guardedApps: [
      {
        id: 'app-1',
        name: 'Discord',
        processName: 'discord.exe',
        dailyLimitMinutes: 45,
        usedSecondsToday: 90,
        enabled: true,
        blockDuringFocus: true,
        isRunningNow: true,
        lastBlockedAt: null,
      },
    ],
    guardedSites: [
      {
        id: 'site-1',
        name: 'X / Twitter',
        domains: ['x.com', 'www.x.com'],
        titleKeywords: ['/ x', 'twitter'],
        enabled: true,
        blockDuringFocus: true,
        alwaysBlock: false,
        lastBlockedAt: null,
      },
    ],
    lockdown: {
      active: false,
      endsAt: null,
      strictMode: true,
      durationMinutes: 60,
    },
    settings: {
      alwaysOnTop: true,
      opacity: 1,
      compactMode: false,
      viewMode: 'full',
      launchOnStartup: false,
      dailyGoalMinutes: 240,
      hostsBlockingSynced: false,
    },
    recentBlocks: [],
  };
}

function makeSyncConfig(overrides: Partial<SyncConfig> = {}): SyncConfig {
  return {
    serverUrl: 'https://focused-api.christianw.dev',
    email: 'dev@example.com',
    sessionToken: 'tok-initial',
    csrfToken: 'csrf-initial',
    deviceId: 'dev-1',
    revision: 3,
    lastSyncedAt: null,
    ...overrides,
  };
}

describe('syncClient fingerprinting', () => {
  it('ignores per-second counter ticks in structural sync fingerprint to prevent sync loops', () => {
    const a = makeSampleState();
    const b = makeSampleState();
    const firstTask = b.tasks[0];
    const firstApp = b.guardedApps[0];
    const today = b.dailyStats['2026-06-15'];

    if (!firstTask || !firstApp || !today) throw new Error('fixture missing entries');

    firstTask.totalSeconds += 1;
    firstTask.todaySeconds = 1;
    today.workedSeconds += 1;
    firstApp.usedSecondsToday += 2;
    firstApp.isRunningNow = false;
    b.timer.elapsedSeconds += 1;

    expect(stateSyncFingerprint(a)).toBe(stateSyncFingerprint(b));
  });

  it('buckets counter fingerprint by whole minutes', () => {
    const a = makeSampleState();
    const b = makeSampleState();
    const c = makeSampleState();

    if (!b.tasks[0] || !c.tasks[0]) throw new Error('fixture missing task');

    b.tasks[0].totalSeconds = 179; // still floor(179/60) === 2
    c.tasks[0].totalSeconds = 180; // crosses to 3m

    expect(stateCountersFingerprint(a)).toBe(stateCountersFingerprint(b));
    expect(stateCountersFingerprint(a)).not.toBe(stateCountersFingerprint(c));
  });
});

describe('syncClient HTTP contract', () => {
  it('authenticates and captures rotated desktop session + CSRF headers', async () => {
    stubFetch(
      async () =>
        new Response(
          JSON.stringify({ success: true, data: { user: { id: 'u1', email: 'a@b.dev' } } }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'X-Focused-Session': 'sess-123',
              'X-Focused-CSRF': 'csrf-456',
            },
          },
        ),
    );

    const res = await authenticateDesktop(
      'login',
      makeSyncConfig({ sessionToken: null }),
      'https://api.test/',
      'a@b.dev',
      'secret-password',
    );

    expect(res.ok).toBe(true);

    if (res.ok) {
      expect(res.config.serverUrl).toBe('https://api.test');
      expect(res.config.sessionToken).toBe('sess-123');
      expect(res.config.csrfToken).toBe('csrf-456');
      expect(res.config.revision).toBe(0);
    }
  });

  it('flags 401 unauthorized on pull and preserves CSRF rotation on push', async () => {
    stubFetch(async () => new Response('', { status: 401 }));
    const pull401 = await pullRemoteState(makeSyncConfig());

    expect(pull401).toEqual({
      ok: false,
      unauthorized: true,
      error: 'Session expired. Sign in again.',
    });

    const sample = makeSampleState();

    stubFetch(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              revision: 4,
              state: sample,
              merged: false,
              updatedAt: '2026-06-15T12:00:00Z',
            },
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'X-Focused-CSRF': 'csrf-rotated',
            },
          },
        ),
    );

    const pushed = await pushRemoteState(makeSyncConfig(), sample);
    expect(pushed.ok).toBe(true);

    if (pushed.ok) {
      expect(pushed.config.revision).toBe(4);
      expect(pushed.config.csrfToken).toBe('csrf-rotated');
      expect(pushed.config.lastSyncedAt).toBe('2026-06-15T12:00:00Z');
    }
  });

  it('always clears local credentials on logout even when network fails', async () => {
    stubFetch(async () => {
      throw new Error('offline');
    });

    const cleared = await logoutDesktop(makeSyncConfig());
    expect(cleared.sessionToken).toBeNull();
    expect(cleared.csrfToken).toBeNull();
    expect(cleared.email).toBeNull();
    expect(cleared.revision).toBe(0);
  });
});

function workspace() {
  const state = makeSampleState();
  state.projects.push({ id: 'work', name: 'Studio', lists: ['Review', 'Later'] });
  state.selectedProjectId = 'work';

  state.tasks = state.tasks.map(t => ({
    ...t,
    projectId: 'work',
    repeatDays: 31,
    todaySeconds: 50,
  }));

  return state;
}

function oldSnapshot() {
  const state = makeSampleState();
  Reflect.deleteProperty(state, 'projects');
  Reflect.deleteProperty(state, 'selectedProjectId');

  return state;
}

describe('workspace compatibility', () => {
  it('only repairs missing workspace fields with a complete local copy', () => {
    expect(canBackfillWorkspace(oldSnapshot(), workspace())).toBe(true);
    expect(canBackfillWorkspace(oldSnapshot(), makeSampleState())).toBe(false);
    expect(canBackfillWorkspace(oldSnapshot(), { ...workspace(), tasks: [] })).toBe(false);
    expect(canBackfillWorkspace(makeSampleState(), workspace())).toBe(false);
  });

  it('preserves missing metadata for matching tasks on an already synced device', () => {
    const local = workspace();
    const remote = oldSnapshot();
    remote.tasks = remote.tasks.map(t => ({ ...t, notes: 'Edited elsewhere' }));
    const result = recoverWorkspace(remote, local, 3);
    expect(result.projects).toEqual(local.projects);

    expect(result.tasks[0]).toMatchObject({
      notes: 'Edited elsewhere',
      projectId: 'work',
      repeatDays: 31,
      todaySeconds: 50,
    });

    expect(recoverWorkspace(remote, local, 0)).toBe(remote);

    expect(
      recoverWorkspace({ ...remote, lastActiveDate: '2026-06-16' }, local, 3).tasks[0]
        ?.todaySeconds,
    ).toBeUndefined();
  });

  it('honors intentional removals and protects against a partial response', () => {
    const local = workspace();
    const incoming = makeSampleState();
    expect(recoverWorkspace(incoming, local, 3)).toBe(incoming);
    expect(retainsWorkspace(local, local)).toBe(true);

    expect(
      retainsWorkspace(local, {
        ...local,
        projects: local.projects.map(p => ({ ...p, lists: [] })),
      }),
    ).toBe(false);

    for (const field of ['projectId', 'repeatDays', 'todaySeconds']) {
      const damaged = workspace();

      for (const task of damaged.tasks) Reflect.deleteProperty(task, field);
      expect(retainsWorkspace(local, damaged)).toBe(false);
    }
  });

  it('rejects a lossy success before applying a conflict or advancing the revision', async () => {
    for (const merged of [true, false]) {
      stubFetch(async () =>
        Response.json({
          success: true,
          data: { state: oldSnapshot(), revision: 4, merged, updatedAt: '2026-06-15T12:00:00Z' },
        }),
      );

      const response = await pushRemoteState(makeSyncConfig(), workspace());
      expect(response.ok).toBe(false);

      if (!response.ok) {
        expect(response.incompatible).toBe(true);
        expect(response.error).toContain('focused-api');
      }
    }
  });
});
