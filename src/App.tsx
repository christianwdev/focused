import { useCallback, useEffect, useState } from 'react';
import type { AppState, MiniPlacement } from '../shared/types';
import { getFocusedApi } from './bridge/focusedApi';
import { CompactChecklist } from './components/CompactChecklist';
import { FullHudShell } from './components/shell/FullHudShell';
import type { NavTab } from './components/shell/NavBar';
import { FocusedProvider } from './context/FocusedContext';
import { useCloudSync } from './hooks/useCloudSync';
import { type ToastMessage, useFocusedActions } from './hooks/useFocusedActions';
import { useWindowMorph } from './hooks/useWindowMorph';
import { reportInstall } from './utils/releases';
import { projectTasks, compareOpenTasks } from './utils/tasks';

const TOAST_DURATION_MS = 5_000;

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<NavTab>('tasks');
  const [settingsTab, setSettingsTab] = useState<'account' | 'general' | null>(null);
  const [focusMenuOpen, setFocusMenuOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [miniPlacement, setMiniPlacement] = useState<MiniPlacement>('down');
  const [miniDrawerOpen, setMiniDrawerOpen] = useState(false);

  const showInfoToast = useCallback((text: string) => setToast({ kind: 'info', text }), []);

  const handleBeforeCollapse = useCallback(() => {
    setFocusMenuOpen(false);
    setSettingsTab(null);
  }, []);

  const handleSetMiniExpanded = useCallback(async (expanded: boolean) => {
    const dir = await getFocusedApi().setMiniExpanded(expanded);
    setMiniPlacement(dir);

    return dir;
  }, []);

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
    miniPlacement,
    onBeforeCollapse: handleBeforeCollapse,
    onStateUpdated: setState,
  });

  useEffect(() => {
    reportInstall().catch(() => undefined);
    let mounted = true;
    const api = getFocusedApi();

    async function loadInitialState() {
      const [initial, cfg, placement] = await Promise.all([
        api.getState(),
        api.getSyncConfig(),
        api.getMiniPlacement(),
      ]);

      if (!mounted) return;
      setState(initial);
      setMiniPlacement(placement);
      initializeSync(initial, cfg);
    }

    loadInitialState().catch(console.error);

    const unsubscribe = api.onStateUpdate(next => {
      if (mounted) setState(next);
    });

    const unsubscribePlacement = api.onMiniPlacement(dir => {
      if (mounted) setMiniPlacement(dir);
    });

    const unsubscribeDrawer = api.onMiniDrawerState(payload => {
      if (!mounted) return;
      setMiniDrawerOpen(payload.open);
      setMiniPlacement(payload.direction);
    });

    return () => {
      mounted = false;
      unsubscribe();
      unsubscribePlacement();
      unsubscribeDrawer();
    };
  }, [initializeSync]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), TOAST_DURATION_MS);

    return () => clearTimeout(id);
  }, [toast]);

  if (!state) {
    return (
      <div className="app-shell app-shell-centered">
        <span className="muted">Loading Focused...</span>
      </div>
    );
  }

  const openTasks = projectTasks(state)
    .filter(t => !t.completed)
    .toSorted(compareOpenTasks);

  const handleToggleTimer = () =>
    state.timer.running ? actions.pauseTimer() : actions.startTimer();

  const isCompact =
    (state.settings.viewMode && state.settings.viewMode !== 'full') || state.settings.compactMode;

  return (
    <FocusedProvider
      value={{
        state,
        openTasks,
        actions,
        toast,
        clearToast: () => setToast(null),
        showError: text => setToast({ kind: 'error', text }),
        syncConfig,
        syncStatus,
        syncError,
        miniPlacement,
        miniDrawerOpen,
        onAuth: handleAuth,
        onSyncNow: handleSyncNow,
        onSignOut: handleSignOut,
        onToggleTimer: handleToggleTimer,
        onSetViewMode: handleSetViewMode,
        onSetMiniExpanded: handleSetMiniExpanded,
      }}
    >
      {isCompact && !morph ? (
        <CompactChecklist />
      ) : (
        <FullHudShell
          tab={tab}
          settingsTab={settingsTab}
          focusMenuOpen={focusMenuOpen}
          morph={morph}
          setTab={setTab}
          setSettingsTab={setSettingsTab}
          setFocusMenuOpen={setFocusMenuOpen}
        />
      )}
    </FocusedProvider>
  );
}
