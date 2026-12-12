import { retainsWorkspace } from './syncWorkspace';
import type { AppState, SyncConfig } from '../../shared/types';

export type SyncStatus = 'disconnected' | 'syncing' | 'synced' | 'offline' | 'error';

type ApiEnvelope<TData> =
  | { success: true; data?: TData; message?: string }
  | { success: false; error?: string; message?: string; fields?: Record<string, string> };

type SyncPullData = {
  workspaceSync?: boolean;
  revision: number;
  state: AppState | null;
  updatedAt: string | null;
  updatedByDevice: string | null;
};

type SyncPushData = {
  revision: number;
  state: AppState;
  merged: boolean;
  updatedAt: string;
};

type AuthUserData = {
  user?: { id: string; email: string | null };
};

function normalizeServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '') || 'https://focused-api.christianw.dev';
}

export function stateSyncFingerprint(state: AppState): string {
  return JSON.stringify({
    lastActiveDate: state.lastActiveDate,
    projects: state.projects,
    tasks: state.tasks.map(({ totalSeconds: _ts, todaySeconds: _today, ...rest }) => rest),
    sessions: state.sessions,
    dailyStats: Object.fromEntries(
      Object.entries(state.dailyStats).map(([k, v]) => [
        k,
        {
          date: v.date,
          sessionsCount: v.sessionsCount,
          blockedAttempts: v.blockedAttempts,
          tasksCompleted: v.tasksCompleted,
        },
      ]),
    ),
    guardedApps: state.guardedApps.map(
      ({ isRunningNow: _r, usedSecondsToday: _u, ...rest }) => rest,
    ),
    guardedSites: state.guardedSites,
    dailyGoalMinutes: state.settings.dailyGoalMinutes,
    timerMode: state.timer.mode,
    activeTaskId: state.timer.activeTaskId,
    targetSeconds: state.timer.targetSeconds,
    autoLockGuard: state.timer.autoLockGuard,
  });
}

export function stateCountersFingerprint(state: AppState): string {
  return JSON.stringify({
    taskSeconds: state.tasks.map(t => [t.id, Math.floor(t.totalSeconds / 60)]),
    dailyWorked: Object.fromEntries(
      Object.entries(state.dailyStats).map(([k, v]) => [k, Math.floor(v.workedSeconds / 60)]),
    ),
    appUsed: state.guardedApps.map(a => [a.id, Math.floor(a.usedSecondsToday / 60)]),
  });
}

function readErrorMessage(body: ApiEnvelope<unknown> | null, fallback: string): string {
  if (body && !body.success) {
    if (body.fields) {
      const first = Object.values(body.fields)[0];

      if (first) return first;
    }

    if (body.message) return body.message;
  }

  return fallback;
}

function mergeResponseTokens(res: Response, config: SyncConfig): SyncConfig {
  const nextSession = res.headers.get('X-Focused-Session') ?? res.headers.get('X-LockIn-Session');
  const nextCsrf = res.headers.get('X-Focused-CSRF') ?? res.headers.get('X-LockIn-CSRF');

  if (!nextSession && !nextCsrf) return config;

  return {
    ...config,
    sessionToken: nextSession ?? config.sessionToken,
    csrfToken: nextCsrf ?? config.csrfToken,
  };
}

function isApiEnvelope<T>(value: unknown): value is ApiEnvelope<T> {
  return typeof value === 'object' && value !== null && 'success' in value;
}

async function parseJsonSafe<T>(res: Response): Promise<ApiEnvelope<T> | null> {
  try {
    const raw: unknown = await res.json();

    return isApiEnvelope<T>(raw) ? raw : null;
  } catch {
    return null;
  }
}

export async function authenticateDesktop(
  mode: 'login' | 'register',
  config: SyncConfig,
  serverUrl: string,
  email: string,
  password: string,
): Promise<{ ok: true; config: SyncConfig } | { ok: false; error: string }> {
  const baseUrl = normalizeServerUrl(serverUrl);

  try {
    const res = await fetch(`${baseUrl}/auth/${mode}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Focused-Client': 'desktop',
      },
      body: JSON.stringify({ email: email.trim(), password }),
    });

    const body = await parseJsonSafe<AuthUserData>(res);

    if (!res.ok || !body?.success) {
      return {
        ok: false,
        error: readErrorMessage(body, `Authentication failed (${String(res.status)}).`),
      };
    }

    const sessionToken =
      res.headers.get('X-Focused-Session') ?? res.headers.get('X-LockIn-Session');

    const csrfToken = res.headers.get('X-Focused-CSRF') ?? res.headers.get('X-LockIn-CSRF');

    if (!sessionToken) {
      return {
        ok: false,
        error: 'Server did not return a desktop session token. Check CORS/server version.',
      };
    }

    return {
      ok: true,
      config: {
        ...config,
        serverUrl: baseUrl,
        email: body.data?.user?.email ?? email.trim().toLowerCase(),
        sessionToken,
        csrfToken,
        revision: 0,
        lastSyncedAt: null,
      },
    };
  } catch {
    return {
      ok: false,
      error: `Could not reach ${baseUrl}. Is the sync server running?`,
    };
  }
}

export async function logoutDesktop(config: SyncConfig): Promise<SyncConfig> {
  if (config.sessionToken) {
    const baseUrl = normalizeServerUrl(config.serverUrl);

    try {
      await fetch(`${baseUrl}/auth/logout`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.sessionToken}`,
          'X-Focused-Client': 'desktop',
          ...(config.csrfToken ? { 'X-CSRF-Token': config.csrfToken } : {}),
        },
      });
    } catch {
      // Best-effort remote revoke; always clear local credentials.
    }
  }

  return {
    ...config,
    email: null,
    sessionToken: null,
    csrfToken: null,
    revision: 0,
    lastSyncedAt: null,
  };
}

export async function pullRemoteState(
  config: SyncConfig,
): Promise<
  | { ok: true; data: SyncPullData; config: SyncConfig }
  | { ok: false; unauthorized: boolean; error: string }
> {
  if (!config.sessionToken) {
    return { ok: false, unauthorized: true, error: 'Not signed in.' };
  }

  const baseUrl = normalizeServerUrl(config.serverUrl);

  try {
    const res = await fetch(`${baseUrl}/sync/state`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${config.sessionToken}`,
        'X-Focused-Client': 'desktop',
      },
    });

    if (res.status === 401) {
      return { ok: false, unauthorized: true, error: 'Session expired. Sign in again.' };
    }

    const body = await parseJsonSafe<SyncPullData>(res);

    if (!res.ok || !body?.success || !body.data) {
      return {
        ok: false,
        unauthorized: false,
        error: readErrorMessage(body, `Pull failed (${String(res.status)}).`),
      };
    }

    return {
      ok: true,
      data: body.data,
      config: mergeResponseTokens(res, config),
    };
  } catch {
    return { ok: false, unauthorized: false, error: 'Sync server unreachable.' };
  }
}

export async function pushRemoteState(
  config: SyncConfig,
  state: AppState,
): Promise<
  | { ok: true; data: SyncPushData; config: SyncConfig }
  | { ok: false; unauthorized: boolean; incompatible?: boolean; error: string }
> {
  if (!config.sessionToken) {
    return { ok: false, unauthorized: true, error: 'Not signed in.' };
  }

  const baseUrl = normalizeServerUrl(config.serverUrl);

  try {
    const res = await fetch(`${baseUrl}/sync/state`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.sessionToken}`,
        'X-Focused-Client': 'desktop',
        ...(config.csrfToken ? { 'X-CSRF-Token': config.csrfToken } : {}),
      },
      body: JSON.stringify({
        baseRevision: config.revision,
        deviceId: config.deviceId,
        state,
      }),
    });

    if (res.status === 401) {
      return { ok: false, unauthorized: true, error: 'Session expired. Sign in again.' };
    }

    const body = await parseJsonSafe<SyncPushData>(res);

    if (!res.ok || !body?.success || !body.data) {
      return {
        ok: false,
        unauthorized: false,
        error: readErrorMessage(body, `Push failed (${String(res.status)}).`),
      };
    }

    if (!retainsWorkspace(state, body.data.state)) {
      return {
        ok: false,
        unauthorized: false,
        incompatible: true,
        error:
          'The sync server failed to preserve workspace data. Update focused-api before syncing again.',
      };
    }

    const nextConfig: SyncConfig = {
      ...mergeResponseTokens(res, config),
      revision: body.data.revision,
      lastSyncedAt: body.data.updatedAt,
    };

    return {
      ok: true,
      data: body.data,
      config: nextConfig,
    };
  } catch {
    return { ok: false, unauthorized: false, error: 'Sync server unreachable.' };
  }
}
