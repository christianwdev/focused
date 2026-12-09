import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppState, SyncConfig } from '../../shared/types';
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
  const lastSyncedFingerprintRef = useRef<string>('');
  const lastCountersFingerprintRef = useRef<string>('');
  const lastSyncAttemptAtRef = useRef<number>(0);
  const syncInFlightRef = useRef(false);
  const pushDebounceRef = useRef<number | null>(null);

  syncConfigRef.current = syncConfig;
  stateRef.current = state;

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
      if (!options?.silent) {
        setSyncStatus('syncing');
      }
      setSyncError(null);

      try {
        if (forcePush) {
          const pushed = await pushRemoteState(cfg, curState);
          if (!pushed.ok) {
            if (pushed.unauthorized) {
              const cleared: SyncConfig = { ...cfg, sessionToken: null, csrfToken: null };
              await persistSyncConfig(cleared);
              setSyncStatus('error');
              setSyncError(pushed.error);
            } else {
              setSyncStatus('offline');
              setSyncError(pushed.error);
            }
            return;
          }

          await persistSyncConfig(pushed.config);
          if (pushed.data.merged) {
            const applied = await getFocusedApi().applySyncedState(pushed.data.state);
            lastSyncedFingerprintRef.current = stateSyncFingerprint(applied);
            lastCountersFingerprintRef.current = stateCountersFingerprint(applied);
            onStateApplied(applied);
          } else {
            lastSyncedFingerprintRef.current = stateSyncFingerprint(curState);
            lastCountersFingerprintRef.current = stateCountersFingerprint(curState);
          }
          setSyncStatus('synced');
          return;
        }

        const pulled = await pullRemoteState(cfg);
        if (!pulled.ok) {
          if (pulled.unauthorized) {
            const cleared: SyncConfig = { ...cfg, sessionToken: null, csrfToken: null };
            await persistSyncConfig(cleared);
            setSyncStatus('error');
            setSyncError(pulled.error);
          } else {
            setSyncStatus('offline');
            setSyncError(pulled.error);
          }
          return;
        }

        let activeCfg = pulled.config;
        if (pulled.data.revision === 0 || !pulled.data.state) {
          const pushed = await pushRemoteState(activeCfg, curState);
          if (pushed.ok) {
            activeCfg = await persistSyncConfig(pushed.config);
            lastSyncedFingerprintRef.current = stateSyncFingerprint(curState);
            lastCountersFingerprintRef.current = stateCountersFingerprint(curState);
            setSyncStatus('synced');
          } else {
            setSyncStatus('offline');
            setSyncError(pushed.error);
          }
          return;
        }

        if (pulled.data.revision > activeCfg.revision) {
          const applied = await getFocusedApi().applySyncedState(pulled.data.state);
          lastSyncedFingerprintRef.current = stateSyncFingerprint(applied);
          lastCountersFingerprintRef.current = stateCountersFingerprint(applied);
          onStateApplied(applied);
          await persistSyncConfig({
            ...activeCfg,
            revision: pulled.data.revision,
            lastSyncedAt: pulled.data.updatedAt,
          });
        } else {
          lastSyncedFingerprintRef.current = stateSyncFingerprint(curState);
          lastCountersFingerprintRef.current = stateCountersFingerprint(curState);
          await persistSyncConfig(activeCfg);
        }
        setSyncStatus('synced');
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
        void runSyncCycle(false, { overrideConfig: cfg });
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
      void runSyncCycle(true, { silent: true });
    }, 1800);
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
      void runSyncCycle(countersChanged, { silent: true });
    }, 60_000);
    const onFocus = () => {
      if (Date.now() - lastSyncAttemptAtRef.current < 15_000) return;
      void runSyncCycle(false, { silent: true });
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

  const handleSyncNow = useCallback(async () => {
    await runSyncCycle(true);
  }, [runSyncCycle]);

  const handleSignOut = useCallback(async () => {
    const cfg = syncConfigRef.current;
    if (!cfg) return;
    const cleared = await logoutDesktop(cfg);
    await persistSyncConfig(cleared);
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
