import type React from 'react';
import type {
  AddGuardedAppPayload,
  AppSettings,
  AppState,
  GuardedAppPatch,
  GuardedSitePatch,
  RunningProcessInfo,
  ProjectEdit,
  TaskPatch,
  TimerConfigPatch,
} from '../../shared/types';
import { getFocusedApi } from '../bridge/focusedApi';

export type ToastMessage = { kind: 'error' | 'info'; text: string };

export interface FocusedActions {
  editProject: (edit: ProjectEdit) => Promise<void>;
  setBoard: (open: boolean) => Promise<boolean>;
  addTask: (title: string, tag: string) => Promise<void>;
  updateTask: (id: string, patch: TaskPatch) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  reorderTask: (id: string, dir: 'up' | 'down') => Promise<void>;
  reorderTasksList: (orderedIds: string[]) => Promise<void>;
  startTimer: (taskId?: string) => Promise<void>;
  pauseTimer: () => Promise<void>;
  stopAndLogTimer: () => Promise<void>;
  resetTimer: () => Promise<void>;
  setTimerConfig: (patch: TimerConfigPatch) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  minimizeToTray: () => Promise<void>;
  downloadUpdate: () => Promise<boolean>;
  openDataFolder: () => Promise<void>;
  quitApp: () => Promise<boolean>;
  getRunningApps: () => Promise<RunningProcessInfo[]>;
  addGuardedApp: (payload: AddGuardedAppPayload) => Promise<boolean>;
  updateGuardedApp: (id: string, patch: GuardedAppPatch) => Promise<void>;
  deleteGuardedApp: (id: string) => Promise<void>;
  addGuardedSite: (payload: {
    name: string;
    domain: string;
    alwaysBlock?: boolean;
  }) => Promise<boolean>;
  updateGuardedSite: (id: string, patch: GuardedSitePatch) => Promise<void>;
  deleteGuardedSite: (id: string) => Promise<void>;
  syncHostsBlock: (mode: 'apply' | 'clear') => Promise<void>;
  startLockdown: (durationMinutes: number, strictMode: boolean) => Promise<void>;
  stopLockdown: (emergencyOverride?: boolean) => Promise<void>;
}

interface UseFocusedActionsOptions {
  setState: React.Dispatch<React.SetStateAction<AppState | null>>;
  setToast: React.Dispatch<React.SetStateAction<ToastMessage | null>>;
}

export function useFocusedActions({
  setState,
  setToast,
}: UseFocusedActionsOptions): FocusedActions {
  const api = getFocusedApi();

  return {
    editProject: async edit => setState(await api.editProject(edit)),
    setBoard: open => api.setBoard(open),
    addTask: async (title, tag) => setState(await api.addTask({ title, tag })),
    updateTask: async (id, patch) => setState(await api.updateTask(id, patch)),
    deleteTask: async id => setState(await api.deleteTask(id)),
    reorderTask: async (id, dir) => setState(await api.reorderTask(id, dir)),
    reorderTasksList: async orderedIds => setState(await api.reorderTasksList(orderedIds)),
    startTimer: async taskId => setState(await api.startTimer(taskId ? { taskId } : undefined)),
    pauseTimer: async () => setState(await api.pauseTimer()),
    stopAndLogTimer: async () => setState(await api.stopAndLogTimer()),
    resetTimer: async () => setState(await api.resetTimer()),
    setTimerConfig: async patch => setState(await api.setTimerConfig(patch)),
    updateSettings: async patch => setState(await api.updateSettings(patch)),
    minimizeToTray: () => api.minimizeToTray(),
    downloadUpdate: () => api.downloadUpdate(),
    openDataFolder: () => api.openDataFolder(),
    quitApp: async () => {
      const res = await api.quitApp(false);

      if (!res.ok && res.error) {
        setToast({ kind: 'error', text: res.error });

        return false;
      }

      return true;
    },
    getRunningApps: () => api.getRunningApps(),
    addGuardedApp: async payload => {
      const res = await api.addGuardedApp(payload);
      setState(res.state);

      if (!res.ok && res.error) {
        setToast({ kind: 'error', text: res.error });

        return false;
      }

      return true;
    },
    updateGuardedApp: async (id, patch) => {
      const res = await api.updateGuardedApp(id, patch);
      setState(res.state);

      if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
    },
    deleteGuardedApp: async id => {
      const res = await api.deleteGuardedApp(id);
      setState(res.state);

      if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
    },
    addGuardedSite: async payload => {
      const res = await api.addGuardedSite(payload);
      setState(res.state);

      if (!res.ok && res.error) {
        setToast({ kind: 'error', text: res.error });

        return false;
      }

      return true;
    },
    updateGuardedSite: async (id, patch) => {
      const res = await api.updateGuardedSite(id, patch);
      setState(res.state);

      if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
    },
    deleteGuardedSite: async id => {
      const res = await api.deleteGuardedSite(id);
      setState(res.state);

      if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
    },
    syncHostsBlock: async mode => {
      const res = await api.syncHostsBlock(mode);
      setState(res.state);

      if (!res.ok && res.error) {
        setToast({ kind: 'error', text: res.error });
      } else if (res.message) {
        setToast({ kind: 'info', text: res.message });
      }
    },
    startLockdown: async (durationMinutes, strictMode) => {
      setState(await api.startLockdown({ durationMinutes, strictMode }));
    },
    stopLockdown: async emergencyOverride => {
      const res = await api.stopLockdown({ emergencyOverride });
      setState(res.state);

      if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
    },
  };
}
