import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppState, SyncConfig } from '../../shared/types';
import { canBackfillWorkspace, recoverWorkspace } from '../utils/syncWorkspace';
import { getFocusedApi } from '../bridge/focusedApi';
import {
  authenticateDesktop,
  logoutDesktop,
  pullRemoteState,
  pushRemoteState,
  stateCountersFingerprint,
  stateSyncFingerprint,
  type SyncStatus,
} from '../utils/syncClient';

const PUSH_DEBOUNCE_MS = 1_800;
const POLL_INTERVAL_MS = 60_000;
const FOCUS_THROTTLE_MS = 15_000;

interface SyncOutcome {
  status: SyncStatus;
  error: string | null;
  appliedState?: AppState;
  fingerprintedState?: AppState;
}

async function pushSnapshot(
  cfg: SyncConfig,
  curState: AppState,
  persistSyncConfig: (next: SyncConfig) => Promise<SyncConfig>,
): Promise<SyncOutcome> {
  const pushed = await pushRemoteState(cfg, curState);

  if (!pushed.ok) {
    if (pushed.unauthorized) {
      await persistSyncConfig({ ...cfg, sessionToken: null, csrfToken: null });

      return { status: 'error', error: pushed.error };
    }

    return { status: pushed.incompatible ? 'error' : 'offline', error: pushed.error };
  }

  await persistSyncConfig(pushed.config);

  if (pushed.data.merged) {
    const applied = await getFocusedApi().applySyncedState(pushed.data.state);

    return { status: 'synced', error: null, appliedState: applied, fingerprintedState: applied };
  }

  return { status: 'synced', error: null, fingerprintedState: curState };
}

async function executeSyncCycle(
  cfg: SyncConfig,
  curState: AppState,
  forcePush: boolean,
  persistSyncConfig: (next: SyncConfig) => Promise<SyncConfig>,
): Promise<SyncOutcome> {
  if (forcePush) return pushSnapshot(cfg, curState, persistSyncConfig);

  const pulled = await pullRemoteState(cfg);

  if (!pulled.ok) {
    if (pulled.unauthorized) {
      await persistSyncConfig({ ...cfg, sessionToken: null, csrfToken: null });

      return { status: 'error', error: pulled.error };
    }

    return { status: 'offline', error: pulled.error };
  }

  const activeCfg = pulled.config;

  // A server upgrade doesn't bump revisions. Backfill an older snapshot
  // only when we know the device owns exactly this revision.
  const backfill =
    pulled.data.workspaceSync &&
    pulled.data.state &&
    canBackfillWorkspace(pulled.data.state, curState) &&
    activeCfg.revision > 0 &&
    pulled.data.revision === activeCfg.revision;

  if (pulled.data.revision === 0 || !pulled.data.state || backfill) {
    return pushSnapshot(activeCfg, curState, persistSyncConfig);
  }

  if (pulled.data.revision > activeCfg.revision) {
    const remote = recoverWorkspace(pulled.data.state, curState, activeCfg.revision);
    const applied = await getFocusedApi().applySyncedState(remote);

    await persistSyncConfig({
      ...activeCfg,
      revision: pulled.data.revision,
      lastSyncedAt: pulled.data.updatedAt,
    });

    return { status: 'synced', error: null, appliedState: applied, fingerprintedState: applied };
  }

  await persistSyncConfig(activeCfg);

  return { status: 'synced', error: null, fingerprintedState: curState };
}

interface UseCloudSyncOptions {
  state: AppState | null;
  onStateApplied: (next: AppState) => void;
  onInfoToast: (text: string) => void;
}

export function useCloudSync({ state, onStateApplied, onInfoToast }: UseCloudSyncOptions) {
  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('disconnected');
  const [syncError, setSyncError] = useState<string | null>(null);

  const syncConfigRef = useRef<SyncConfig | null>(null);
  const stateRef = useRef<AppState | null>(null);
  const lastSyncedFingerprintRef = useRef('');
  const lastCountersFingerprintRef = useRef('');
  const lastSyncAttemptAtRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const pushDebounceRef = useRef<number | null>(null);

  useEffect(() => {
    syncConfigRef.current = syncConfig;
    stateRef.current = state;
  }, [syncConfig, state]);

  const persistSyncConfig = useCallback(async (next: SyncConfig): Promise<SyncConfig> => {
    const saved = await getFocusedApi().setSyncConfig(next);
    syncConfigRef.current = saved;
    setSyncConfig(saved);

    return saved;
  }, []);

  const runSyncCycle = useCallback(
    async (forcePush: boolean, options?: { overrideConfig?: SyncConfig; silent?: boolean }) => {
      const cfg = options?.overrideConfig ?? syncConfigRef.current;
      const curState = stateRef.current;

      if (!cfg?.sessionToken || !curState || syncInFlightRef.current) return;

      syncInFlightRef.current = true;
      lastSyncAttemptAtRef.current = Date.now();

      if (!options?.silent) setSyncStatus('syncing');
      setSyncError(null);

      try {
        // A failed or busy push leaves edits pending. Never mark them synced
        // just because a later poll or focus pull found no newer revision.
        const shouldPush =
          forcePush ||
          (!options?.overrideConfig &&
            stateSyncFingerprint(curState) !== lastSyncedFingerprintRef.current);

        const outcome = await executeSyncCycle(cfg, curState, shouldPush, persistSyncConfig);

        if (outcome.fingerprintedState) {
          lastSyncedFingerprintRef.current = stateSyncFingerprint(outcome.fingerprintedState);
          lastCountersFingerprintRef.current = stateCountersFingerprint(outcome.fingerprintedState);
        }

        if (outcome.appliedState) onStateApplied(outcome.appliedState);
        setSyncStatus(outcome.status);
        setSyncError(outcome.error);
      } catch (error) {
        setSyncStatus('error');
        setSyncError(error instanceof Error ? error.message : 'Could not apply synced data.');
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [onStateApplied, persistSyncConfig],
  );

  const initializeSync = useCallback(
    (initial: AppState, cfg: SyncConfig) => {
      setSyncConfig(cfg);
      syncConfigRef.current = cfg;
      stateRef.current = initial;
      lastSyncedFingerprintRef.current = stateSyncFingerprint(initial);
      lastCountersFingerprintRef.current = stateCountersFingerprint(initial);

      if (cfg.sessionToken) {
        runSyncCycle(false, { overrideConfig: cfg }).catch(console.error);
      }
    },
    [runSyncCycle],
  );

  const currentFingerprint = state ? stateSyncFingerprint(state) : '';

  useEffect(() => {
    if (!syncConfig?.sessionToken || !currentFingerprint) return undefined;

    if (currentFingerprint === lastSyncedFingerprintRef.current) return undefined;

    if (pushDebounceRef.current) window.clearTimeout(pushDebounceRef.current);

    pushDebounceRef.current = window.setTimeout(() => {
      pushDebounceRef.current = null;

      if (currentFingerprint === lastSyncedFingerprintRef.current) return;
      runSyncCycle(true, { silent: true }).catch(console.error);
    }, PUSH_DEBOUNCE_MS);

    return () => {
      if (pushDebounceRef.current) {
        window.clearTimeout(pushDebounceRef.current);
        pushDebounceRef.current = null;
      }
    };
  }, [currentFingerprint, syncConfig?.sessionToken, runSyncCycle]);

  useEffect(() => {
    if (!syncConfig?.sessionToken) return undefined;

    const poll = window.setInterval(() => {
      const curState = stateRef.current;

      const countersChanged =
        curState !== null &&
        stateCountersFingerprint(curState) !== lastCountersFingerprintRef.current;

      runSyncCycle(countersChanged, { silent: true }).catch(console.error);
    }, POLL_INTERVAL_MS);

    const onFocus = () => {
      if (Date.now() - lastSyncAttemptAtRef.current < FOCUS_THROTTLE_MS) return;
      runSyncCycle(false, { silent: true }).catch(console.error);
    };

    window.addEventListener('focus', onFocus);

    return () => {
      window.clearInterval(poll);
      window.removeEventListener('focus', onFocus);
    };
  }, [syncConfig?.sessionToken, runSyncCycle]);

  const handleAuth = useCallback(
    async (
      mode: 'login' | 'register',
      serverUrl: string,
      email: string,
      password: string,
    ): Promise<string | null> => {
      const base = syncConfigRef.current ?? (await getFocusedApi().getSyncConfig());
      const res = await authenticateDesktop(mode, base, serverUrl, email, password);

      if (!res.ok) return res.error;
      const saved = await persistSyncConfig(res.config);
      await runSyncCycle(false, { overrideConfig: saved });
      onInfoToast(`Signed in as ${saved.email ?? email}`);

      return null;
    },
    [onInfoToast, persistSyncConfig, runSyncCycle],
  );

  const handleSyncNow = useCallback(async () => runSyncCycle(true), [runSyncCycle]);

  const handleSignOut = useCallback(async () => {
    const cfg = syncConfigRef.current;

    if (!cfg) return;
    await persistSyncConfig(await logoutDesktop(cfg));
    setSyncStatus('disconnected');
    setSyncError(null);
    onInfoToast('Signed out of Cloud Sync.');
  }, [onInfoToast, persistSyncConfig]);

  return {
    syncConfig,
    syncStatus,
    syncError,
    initializeSync,
    handleAuth,
    handleSyncNow,
    handleSignOut,
  };
}
