import type React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppState, TaskItem } from '../shared/types';
import { getFocusedApi } from './bridge/focusedApi';
import { CompactChecklist } from './components/CompactChecklist';
import { FullHudShell } from './components/shell/FullHudShell';
import type { NavTab } from './components/shell/NavBar';
import { useCloudSync } from './hooks/useCloudSync';
import { useWindowMorph } from './hooks/useWindowMorph';

function compareOpenTasks(a: TaskItem, b: TaskItem): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return a.order - b.order;
}

export const App: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<NavTab>('tasks');
  const [settingsTab, setSettingsTab] = useState<'account' | 'general' | null>(null);
  const [focusMenuOpen, setFocusMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const showInfoToast = useCallback((text: string) => setToast({ kind: 'info', text }), []);
  const handleBeforeCollapse = useCallback(() => {
    setFocusMenuOpen(false);
    setSettingsTab(null);
  }, []);
  const handleSetMiniExpanded = useCallback(
    (expanded: boolean) => getFocusedApi().setMiniExpanded(expanded),
    [],
  );

  const sync = useCloudSync({ state, onStateApplied: setState, onInfoToast: showInfoToast });
  const { morph, handleSetViewMode } = useWindowMorph({
    onBeforeCollapse: handleBeforeCollapse,
    onStateUpdated: setState,
  });

  useEffect(() => {
    let mounted = true;
    const api = getFocusedApi();
    void (async () => {
      const [initial, cfg] = await Promise.all([api.getState(), api.getSyncConfig()]);
      if (!mounted) return;
      setState(initial);
      sync.initializeSync(initial, cfg);
    })();
    const unsubscribe = api.onStateUpdate(next => {
      if (mounted) setState(next);
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [sync.initializeSync]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  const openTasks = useMemo(
    () => (state ? state.tasks.filter(t => !t.completed).toSorted(compareOpenTasks) : []),
    [state],
  );

  if (!state) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <span className="muted">Loading Focused...</span>
      </div>
    );
  }

  const api = getFocusedApi();
  const handleToggleTimer = async () => {
    setState(state.timer.running ? await api.pauseTimer() : await api.startTimer());
  };

  const isCompact =
    (state.settings.viewMode && state.settings.viewMode !== 'full') || state.settings.compactMode;

  if (isCompact && !morph) {
    return (
      <CompactChecklist
        state={state}
        onExpand={currentCardH => handleSetViewMode('full', currentCardH)}
        onSetMiniExpanded={handleSetMiniExpanded}
        onToggleTimer={handleToggleTimer}
        onFocusTask={async taskId => setState(await api.startTimer({ taskId }))}
        onCompleteTask={async taskId => setState(await api.updateTask(taskId, { completed: true }))}
        onTogglePin={async () =>
          setState(await api.updateSettings({ alwaysOnTop: !state.settings.alwaysOnTop }))
        }
        onHideToTray={() => api.minimizeToTray()}
      />
    );
  }

  return (
    <FullHudShell
      state={state}
      openTasks={openTasks}
      tab={tab}
      settingsTab={settingsTab}
      focusMenuOpen={focusMenuOpen}
      toast={toast}
      morph={morph}
      syncConfig={sync.syncConfig}
      syncStatus={sync.syncStatus}
      syncError={sync.syncError}
      setState={setState}
      setTab={setTab}
      setSettingsTab={setSettingsTab}
      setFocusMenuOpen={setFocusMenuOpen}
      setToast={setToast}
      onToggleTimer={handleToggleTimer}
      onSetViewMode={handleSetViewMode}
      onAuth={sync.handleAuth}
      onSyncNow={sync.handleSyncNow}
      onSignOut={sync.handleSignOut}
    />
  );
};
