import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  ChevronDown,
  Clock,
  Cloud,
  Lock,
  Minimize2,
  Minus,
  Pause,
  Pin,
  PinOff,
  Play,
  Settings,
  Shield,
  X,
} from 'lucide-react';
import type { AppState, CornerAnchor } from '../shared/types';
import { getFocusedApi } from './bridge/focusedApi';
import { ChecklistView } from './components/ChecklistView';
import { CompactChecklist } from './components/CompactChecklist';
import { FocusView } from './components/FocusView';
import { GuardView } from './components/GuardView';
import { SettingsModal } from './components/SettingsModal';
import { useCloudSync } from './hooks/useCloudSync';
import { useWindowMorph } from './hooks/useWindowMorph';
import { formatClock, formatDurationCompact, getTodayKey } from './utils/format';
import { getTagColor } from './utils/tags';

type Tab = 'tasks' | 'focus' | 'guard';

function cornerStageClass(corner: CornerAnchor): string {
  return `corner-${corner}`;
}

export const App: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>('tasks');
  const [settingsTab, setSettingsTab] = useState<'account' | 'general' | null>(null);
  const [focusMenuOpen, setFocusMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const focusMenuRef = useRef<HTMLDivElement | null>(null);

  const showInfoToast = useCallback((text: string) => {
    setToast({ kind: 'info', text });
  }, []);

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

  const handleBeforeCollapse = useCallback(() => {
    setFocusMenuOpen(false);
    setSettingsTab(null);
  }, []);

  const handleSetMiniExpanded = useCallback(
    (expanded: boolean) => getFocusedApi().setMiniExpanded(expanded),
    [],
  );

  const { morph, handleSetViewMode } = useWindowMorph({
    onBeforeCollapse: handleBeforeCollapse,
    onStateUpdated: setState,
  });

  useEffect(() => {
    if (!focusMenuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (
        focusMenuRef.current &&
        e.target instanceof Node &&
        !focusMenuRef.current.contains(e.target)
      ) {
        setFocusMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocusMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [focusMenuOpen]);

  useEffect(() => {
    let mounted = true;
    const api = getFocusedApi();
    void (async () => {
      const [initial, cfg] = await Promise.all([api.getState(), api.getSyncConfig()]);
      if (!mounted) return;
      setState(initial);
      initializeSync(initial, cfg);
    })();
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
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  if (!state) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <span className="muted">Loading Focused...</span>
      </div>
    );
  }

  const api = getFocusedApi();

  const handleToggleTimer = async () => {
    if (state.timer.running) {
      setState(await api.pauseTimer());
    } else {
      setState(await api.startTimer());
    }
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
        onFocusTask={async taskId => {
          setState(await api.startTimer({ taskId }));
        }}
        onCompleteTask={async taskId => {
          setState(await api.updateTask(taskId, { completed: true }));
        }}
        onTogglePin={async () => {
          setState(await api.updateSettings({ alwaysOnTop: !state.settings.alwaysOnTop }));
        }}
        onHideToTray={() => api.minimizeToTray()}
      />
    );
  }

  const todayKey = getTodayKey();
  const today = state.dailyStats[todayKey] ?? {
    date: todayKey,
    workedSeconds: 0,
    sessionsCount: 0,
    blockedAttempts: 0,
    tasksCompleted: 0,
  };

  const goalSeconds = Math.max(60, state.settings.dailyGoalMinutes * 60);
  const goalPct = Math.min(100, (today.workedSeconds / goalSeconds) * 100);
  const activeTask =
    state.tasks.find(t => t.id === state.timer.activeTaskId) ??
    state.tasks.find(t => !t.completed) ??
    null;

  const ribbonClock =
    state.timer.mode === 'focus'
      ? Math.max(0, state.timer.targetSeconds - state.timer.elapsedSeconds)
      : state.timer.elapsedSeconds;

  const remainingTasksCount = state.tasks.filter(t => !t.completed).length;
  const activeGuardsCount =
    state.guardedApps.filter(a => a.enabled).length +
    state.guardedSites.filter(s => s.enabled).length;
  const locked = state.lockdown.active;
  const running = state.timer.running;

  const openTasksCount = state.tasks.filter(t => !t.completed).length;
  const upNextCount = Math.max(0, openTasksCount - (activeTask ? 1 : 0));

  const fullShellContent = (
    <div
      className={`app-shell ${locked ? 'lockdown-mode' : running ? 'focus-mode' : ''}`}
      style={
        morph
          ? {
              width: morph.fullW - 2,
              height: morph.fullH - 2,
              border: 'none',
              borderRadius: 0,
              boxShadow: 'none',
            }
          : undefined
      }
    >
      {/* Minimal Draggable Titlebar */}
      <div className="titlebar">
        <div className="brand-wrap">
          <div className={`brand-mark ${locked ? 'locked' : running ? 'focus' : ''}`}>
            <Lock size={10} strokeWidth={2.6} />
          </div>
          <span className="brand-title">Focused</span>
          {locked ? (
            <span className="status-chip locked">
              <span className="live-dot" />
              Locked
            </span>
          ) : running ? (
            <span className="status-chip focus">
              <span className="live-dot" />
              Focus
            </span>
          ) : null}
        </div>

        <div className="titlebar-controls">
          <button
            type="button"
            className={`icon-btn ${syncConfig?.sessionToken && syncStatus === 'synced' ? 'active' : ''}`}
            onClick={() => setSettingsTab('account')}
            title={
              !syncConfig?.sessionToken
                ? 'Sign in to Cloud Sync'
                : syncStatus === 'synced'
                  ? `Synced · ${syncConfig.email ?? 'account'}`
                  : syncStatus === 'syncing'
                    ? 'Syncing...'
                    : `Sync ${syncStatus}`
            }
          >
            <Cloud
              size={13}
              color={
                !syncConfig?.sessionToken
                  ? undefined
                  : syncStatus === 'offline'
                    ? '#f5a524'
                    : syncStatus === 'synced'
                      ? '#2dd4a0'
                      : undefined
              }
            />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSettingsTab('general')}
            title="Settings"
          >
            <Settings size={13} />
          </button>

          <button
            className={`icon-btn ${state.settings.alwaysOnTop ? 'active' : ''}`}
            onClick={() => {
              void (async () => {
                const next = await api.updateSettings({
                  alwaysOnTop: !state.settings.alwaysOnTop,
                });
                setState(next);
              })();
            }}
            title={state.settings.alwaysOnTop ? 'Pinned on top' : 'Pin always on top'}
          >
            {state.settings.alwaysOnTop ? <Pin size={13} /> : <PinOff size={13} />}
          </button>

          <span className="titlebar-sep" />

          <button
            className="icon-btn"
            onClick={() => void handleSetViewMode('pill')}
            title="Compact mini-checklist"
          >
            <Minimize2 size={13} />
          </button>

          <button
            className="icon-btn"
            onClick={() => void api.minimizeToTray()}
            title="Hide to system tray (keeps running)"
          >
            <Minus size={13} />
          </button>
        </div>
      </div>

      {/* Compact Focus Strip with 1-click Task Switcher + Razor Goal Bar */}
      <div className="focus-strip-wrap" ref={focusMenuRef}>
        <div className={`focus-strip ${running ? 'running' : ''}`}>
          <button
            type="button"
            className="focus-strip-left focus-strip-trigger"
            onClick={() => setFocusMenuOpen(v => !v)}
            title="Click to switch active task"
          >
            <div className="focus-strip-title-row">
              <span className="focus-strip-title">
                {activeTask ? activeTask.title : 'All tasks done'}
              </span>
              <ChevronDown
                size={12}
                className={`focus-strip-caret ${focusMenuOpen ? 'open' : ''}`}
              />
            </div>
            <div className="focus-strip-meta">
              {activeTask?.tag && (
                <span className="project-dot-label" style={{ fontSize: 10.5 }}>
                  <span className="p-dot" style={{ background: getTagColor(activeTask.tag) }} />
                  {activeTask.tag}
                </span>
              )}
              <span className="tabular" style={{ fontSize: 10.5 }}>
                {formatDurationCompact(today.workedSeconds)} /{' '}
                {Math.round((state.settings.dailyGoalMinutes / 60) * 10) / 10}h today
              </span>
            </div>
          </button>

          <div className="focus-strip-right">
            <span className={`strip-clock tabular ${running ? 'running' : ''}`}>
              {formatClock(ribbonClock)}
            </span>
            <button
              className={`strip-play ${running ? 'running' : ''}`}
              onClick={() => void handleToggleTimer()}
              title={running ? 'Pause timer' : 'Start working'}
            >
              {running ? <Pause size={12} /> : <Play size={12} style={{ marginLeft: 1 }} />}
            </button>
          </div>

          <div className="razor-progress">
            <div className="razor-progress-fill" style={{ width: `${goalPct}%` }} />
          </div>
        </div>

        {focusMenuOpen && (
          <div className="focus-switcher-popover">
            <div className="ac-hint">
              <span>Switch active task</span>
              <span>Click to focus</span>
            </div>
            {state.tasks
              .filter(t => !t.completed)
              .toSorted((a, b) => (a.pinned === b.pinned ? a.order - b.order : a.pinned ? -1 : 1))
              .map(t => {
                const isCurrent = activeTask?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`picker-option ${isCurrent ? 'selected' : ''}`}
                    onClick={() => {
                      setFocusMenuOpen(false);
                      void (async () => {
                        const next = await api.setTimerConfig({ activeTaskId: t.id });
                        setState(next);
                      })();
                    }}
                  >
                    {t.tag ? (
                      <span className="p-dot" style={{ background: getTagColor(t.tag) }} />
                    ) : (
                      <span className="p-dot" style={{ background: 'rgba(255,255,255,0.25)' }} />
                    )}
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {t.title}
                    </span>
                    {isCurrent && <Check size={11} color="#2dd4a0" />}
                  </button>
                );
              })}
          </div>
        )}
      </div>

      {/* Clean Sliding-Glider Navigation */}
      <div className="nav-bar">
        <button
          className={`nav-item ${tab === 'tasks' ? 'active' : ''}`}
          onClick={() => setTab('tasks')}
        >
          <CheckSquare size={12} />
          Tasks
          <span className="nav-pill">{remainingTasksCount}</span>
        </button>
        <button
          className={`nav-item ${tab === 'focus' ? 'active' : ''}`}
          onClick={() => setTab('focus')}
        >
          <Clock size={12} />
          Focus
          {running && <span className="nav-pill mint">ON</span>}
        </button>
        <button
          className={`nav-item ${tab === 'guard' ? 'active' : ''}`}
          onClick={() => setTab('guard')}
        >
          <Shield size={12} />
          Guard
          <span className={`nav-pill ${locked ? 'crimson' : ''}`}>
            {locked ? 'LOCK' : activeGuardsCount}
          </span>
        </button>
        <div
          className={`nav-glider ${tab === 'focus' ? 'mint' : tab === 'guard' ? 'crimson' : ''}`}
          style={{
            transform: `translateX(${tab === 'tasks' ? 0 : tab === 'focus' ? 100 : 200}%)`,
          }}
        >
          <div className="nav-glider-inner" />
        </div>
      </div>

      {toast && (
        <div className={`toast ${toast.kind}`}>
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)}>
            <X size={13} />
          </button>
        </div>
      )}

      <div className="content-area">
        <div key={tab} className="tab-stage">
          {tab === 'tasks' && (
            <ChecklistView
              state={state}
              onAddTask={async (title, tag) => {
                setState(await api.addTask({ title, tag }));
              }}
              onUpdateTask={async (id, patch) => {
                setState(await api.updateTask(id, patch));
              }}
              onDeleteTask={async id => {
                setState(await api.deleteTask(id));
              }}
              onReorderTask={async (id, dir) => {
                setState(await api.reorderTask(id, dir));
              }}
              onReorderList={async orderedIds => {
                setState(await api.reorderTasksList(orderedIds));
              }}
              onFocusTask={async taskId => {
                setState(await api.startTimer({ taskId }));
              }}
              onPauseTimer={async () => {
                setState(await api.pauseTimer());
              }}
            />
          )}

          {tab === 'focus' && (
            <FocusView
              state={state}
              onStart={async () => setState(await api.startTimer())}
              onPause={async () => setState(await api.pauseTimer())}
              onStopAndLog={async () => setState(await api.stopAndLogTimer())}
              onReset={async () => setState(await api.resetTimer())}
              onConfig={async patch => setState(await api.setTimerConfig(patch))}
            />
          )}

          {tab === 'guard' && (
            <GuardView
              state={state}
              onError={text => setToast({ kind: 'error', text })}
              onGetRunningApps={() => api.getRunningApps()}
              onAddApp={async payload => {
                const res = await api.addGuardedApp(payload);
                setState(res.state);
                if (!res.ok && res.error) {
                  setToast({ kind: 'error', text: res.error });
                  return false;
                }
                return true;
              }}
              onUpdateApp={async (id, patch) => {
                const res = await api.updateGuardedApp(id, patch);
                setState(res.state);
                if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
              }}
              onDeleteApp={async id => {
                const res = await api.deleteGuardedApp(id);
                setState(res.state);
                if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
              }}
              onAddSite={async payload => {
                const res = await api.addGuardedSite(payload);
                setState(res.state);
                if (!res.ok && res.error) {
                  setToast({ kind: 'error', text: res.error });
                  return false;
                }
                return true;
              }}
              onUpdateSite={async (id, patch) => {
                const res = await api.updateGuardedSite(id, patch);
                setState(res.state);
                if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
              }}
              onDeleteSite={async id => {
                const res = await api.deleteGuardedSite(id);
                setState(res.state);
                if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
              }}
              onSyncHosts={async mode => {
                const res = await api.syncHostsBlock(mode);
                setState(res.state);
                if (!res.ok && res.error) {
                  setToast({ kind: 'error', text: res.error });
                } else if (res.message) {
                  setToast({ kind: 'info', text: res.message });
                }
              }}
              onStartLockdown={async (durationMinutes, strictMode) => {
                setState(await api.startLockdown({ durationMinutes, strictMode }));
              }}
              onStopLockdown={async emergencyOverride => {
                const res = await api.stopLockdown({ emergencyOverride });
                setState(res.state);
                if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
              }}
            />
          )}
        </div>
      </div>

      {settingsTab && (
        <SettingsModal
          initialTab={settingsTab}
          settings={state.settings}
          strictLockActive={state.lockdown.active && state.lockdown.strictMode}
          syncConfig={syncConfig}
          syncStatus={syncStatus}
          syncError={syncError}
          onClose={() => setSettingsTab(null)}
          onUpdate={async patch => setState(await api.updateSettings(patch))}
          onOpenDataFolder={() => api.openDataFolder()}
          onAuth={handleAuth}
          onSyncNow={handleSyncNow}
          onSignOut={handleSignOut}
          onQuit={async () => {
            const res = await api.quitApp(false);
            if (!res.ok && res.error) {
              setSettingsTab(null);
              setToast({ kind: 'error', text: res.error });
            }
          }}
        />
      )}
    </div>
  );

  const showCompactGeom = morph
    ? (morph.direction === 'to-compact' && morph.stage === 'animating') ||
      (morph.direction === 'to-full' && morph.stage === 'start')
    : false;

  const cardW = morph ? (showCompactGeom ? 336 : morph.fullW) : undefined;
  const cardH = morph ? (showCompactGeom ? morph.compactH : morph.fullH) : undefined;
  const cardMargin = morph ? (showCompactGeom ? 4 : 0) : undefined;
  const cardRadius = 13;
  const isBottomCorner = morph ? morph.corner.startsWith('bottom') : false;

  const miniProgressPct =
    state.timer.mode === 'focus' && state.timer.targetSeconds > 0
      ? Math.min(100, (state.timer.elapsedSeconds / state.timer.targetSeconds) * 100)
      : goalPct;

  // Keep identical DOM tree depth (div > div > div > fullShellContent) whether morphing or idle
  // so React NEVER unmounts/remounts ChecklistView or replays entry animations when morph ends.
  return (
    <div className={morph ? `morph-stage ${cornerStageClass(morph.corner)}` : 'hud-root-stage'}>
      <div
        className={
          morph
            ? `morph-card ${showCompactGeom ? 'compact-geom' : 'full-geom'} ${
                locked ? 'lockdown-mode' : running ? 'focus-mode' : ''
              } ${morph.stage === 'animating' ? 'is-animating' : ''}`
            : 'hud-root-card'
        }
        style={
          morph
            ? {
                width: cardW,
                height: cardH,
                margin: cardMargin,
                borderRadius: cardRadius,
              }
            : undefined
        }
      >
        {/* Full HUD layer: stays mounted continuously across morph -> idle handoff */}
        <div
          className={
            morph
              ? `morph-layer morph-full-layer ${
                  showCompactGeom ? 'is-hidden' : 'is-visible'
                } ${isBottomCorner ? 'from-bottom' : 'from-top'}`
              : 'hud-root-layer'
          }
        >
          {fullShellContent}
        </div>

        {/* Shared Compact Hero layer: only mounted during the morph transition */}
        {morph && (
          <div
            className={`morph-layer morph-mini-layer ${
              showCompactGeom ? 'is-visible' : 'is-hidden'
            } ${isBottomCorner ? 'from-bottom' : 'from-top'}`}
          >
            <div className="mini-hero" style={{ width: 334 }}>
              <div className="mini-hero-left">
                {activeTask && (
                  <div className="check-wrap" style={{ marginTop: 0 }}>
                    <span className="check-ring" />
                  </div>
                )}
                <div className="mini-hero-text">
                  <div className="mini-hero-title">
                    <span className="task-name-wrap">
                      {activeTask ? activeTask.title : 'All tasks complete'}
                    </span>
                  </div>
                  <div className="mini-hero-sub">
                    {activeTask?.tag && (
                      <span className="project-dot-label" style={{ fontSize: 10 }}>
                        <span
                          className="p-dot"
                          style={{ background: getTagColor(activeTask.tag) }}
                        />
                        {activeTask.tag}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="mini-hero-right">
                <div className="mini-hover-win" />
                <span className={`tabular mini-hero-clock ${running ? 'running' : ''}`}>
                  {formatClock(ribbonClock)}
                </span>
                <span
                  className={`strip-play ${running ? 'running' : ''}`}
                  style={{ width: 25, height: 25 }}
                >
                  {running ? <Pause size={11} /> : <Play size={11} style={{ marginLeft: 1 }} />}
                </span>
                {upNextCount > 0 && (
                  <span className="mini-collapse-btn">
                    <span className="tabular">{upNextCount}</span>
                    <ChevronDown size={12} className="mini-chevron" />
                  </span>
                )}
              </div>
              <div className="razor-progress">
                <div
                  className="razor-progress-fill"
                  style={{
                    width: `${miniProgressPct}%`,
                    background: locked ? '#f43f5e' : running ? '#2dd4a0' : 'rgba(255,255,255,0.24)',
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
