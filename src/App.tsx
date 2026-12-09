import { useCallback, useEffect, useState } from 'react';
import type { AppState } from '../shared/types';
import { getFocusedApi } from './bridge/focusedApi';
import { CompactChecklist } from './components/CompactChecklist';
import { FullHudShell } from './components/shell/FullHudShell';
import type { NavTab } from './components/shell/NavBar';
import { useCloudSync } from './hooks/useCloudSync';
import { type ToastMessage, useFocusedActions } from './hooks/useFocusedActions';
import { useWindowMorph } from './hooks/useWindowMorph';
import { compareOpenTasks } from './utils/tasks';

const TOAST_DURATION_MS = 5_000;

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<NavTab>('tasks');
  const [settingsTab, setSettingsTab] = useState<'account' | 'general' | null>(null);
  const [focusMenuOpen, setFocusMenuOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showInfoToast = useCallback((text: string) => setToast({ kind: 'info', text }), []);

  const handleBeforeCollapse = useCallback(() => {
    setFocusMenuOpen(false);
    setSettingsTab(null);
  }, []);

  const handleSetMiniExpanded = useCallback(
    (expanded: boolean) => getFocusedApi().setMiniExpanded(expanded),
    [],
  );

  const actions = useFocusedActions({ setState, setToast });

  const {
    syncConfig,
    syncStatus,
    syncError,
    initializeSync,
    handleAuth,
    handleSyncNow,
    handleSignOut,
  } = useCloudSync({
    state,
    onStateApplied: setState,
    onInfoToast: showInfoToast,
  });

  const { morph, handleSetViewMode } = useWindowMorph({
    onBeforeCollapse: handleBeforeCollapse,
    onStateUpdated: setState,
  });

  useEffect(() => {
    let mounted = true;
    const api = getFocusedApi();

    async function loadInitialState() {
      const [initial, cfg] = await Promise.all([api.getState(), api.getSyncConfig()]);

      if (!mounted) return;
      setState(initial);
      initializeSync(initial, cfg);
    }

    loadInitialState().catch(console.error);

    const unsubscribe = api.onStateUpdate(next => {
      if (mounted) setState(next);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [initializeSync]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), TOAST_DURATION_MS);

    return () => clearTimeout(id);
  }, [toast]);

  if (!state) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <span className="muted">Loading Focused...</span>
      </div>
    );
  }

  const openTasks = state.tasks.filter(t => !t.completed).toSorted(compareOpenTasks);

  const handleToggleTimer = () =>
    state.timer.running ? actions.pauseTimer() : actions.startTimer();

  const isCompact =
    (state.settings.viewMode && state.settings.viewMode !== 'full') || state.settings.compactMode;

  if (isCompact && !morph) {
    return (
      <CompactChecklist
        state={state}
        onExpand={currentCardH => handleSetViewMode('full', currentCardH)}
        onSetMiniExpanded={handleSetMiniExpanded}
        onToggleTimer={handleToggleTimer}
        onFocusTask={actions.startTimer}
        onCompleteTask={taskId => actions.updateTask(taskId, { completed: true })}
        onTogglePin={() => actions.updateSettings({ alwaysOnTop: !state.settings.alwaysOnTop })}
        onHideToTray={actions.minimizeToTray}
      />
    );
  }

  return (
    <FullHudShell
      state={state}
      openTasks={openTasks}
      actions={actions}
      tab={tab}
      settingsTab={settingsTab}
      focusMenuOpen={focusMenuOpen}
      toast={toast}
      morph={morph}
      syncConfig={syncConfig}
      syncStatus={syncStatus}
      syncError={syncError}
      setTab={setTab}
      setSettingsTab={setSettingsTab}
      setFocusMenuOpen={setFocusMenuOpen}
      setToast={setToast}
      onToggleTimer={handleToggleTimer}
      onSetViewMode={handleSetViewMode}
      onAuth={handleAuth}
      onSyncNow={handleSyncNow}
      onSignOut={handleSignOut}
    />
  );
}
