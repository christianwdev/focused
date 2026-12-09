import { createContext, useContext } from 'react';
import type { AppState, MiniPlacement, SyncConfig, TaskItem, ViewMode } from '../../shared/types';
import type { FocusedActions, ToastMessage } from '../hooks/useFocusedActions';
import type { SyncStatus } from '../utils/syncClient';

export interface FocusedContextValue {
  state: AppState;
  openTasks: TaskItem[];
  actions: FocusedActions;
  toast: ToastMessage | null;
  clearToast: () => void;
  showError: (text: string) => void;
  syncConfig: SyncConfig | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  miniPlacement: MiniPlacement;
  miniDrawerOpen: boolean;
  onAuth: (
    mode: 'login' | 'register',
    serverUrl: string,
    email: string,
    password: string,
  ) => Promise<string | null>;
  onSyncNow: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onToggleTimer: () => Promise<void>;
  onSetViewMode: (mode: ViewMode, compactStartH?: number) => Promise<void>;
  onSetMiniExpanded: (expanded: boolean) => Promise<MiniPlacement>;
}

const FocusedContext = createContext<FocusedContextValue | null>(null);

export const FocusedProvider = FocusedContext.Provider;

export function useFocused(): FocusedContextValue {
  const ctx = useContext(FocusedContext);

  if (!ctx) {
    throw new Error('useFocused must be used inside FocusedProvider');
  }

  return ctx;
}
