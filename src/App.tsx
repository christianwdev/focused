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
import type { AppState, CornerAnchor, SyncConfig, ViewMode } from '../shared/types';
import { ChecklistView, getTagColor } from './components/ChecklistView';
import { CompactChecklist } from './components/CompactChecklist';
import { FocusView } from './components/FocusView';
import { GuardView } from './components/GuardView';
import { SettingsModal } from './components/SettingsModal';
import { formatClock, formatDurationCompact, getTodayKey } from './utils/format';
import {
  authenticateDesktop,
  logoutDesktop,
  pullRemoteState,
  pushRemoteState,
  stateCountersFingerprint,
  stateSyncFingerprint,
  type SyncStatus,
} from './utils/syncClient';

type Tab = 'tasks' | 'focus' | 'guard';

function cornerStageClass(corner: CornerAnchor): string {
  return `corner-${corner}`;
}

interface MorphState {
  direction: 'to-compact' | 'to-full';
  stage: 'start' | 'animating';
  corner: CornerAnchor;
  fullW: number;
  fullH: number;
  compactH: number;
}

export const App: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>('tasks');
  const [settingsTab, setSettingsTab] = useState<'account' | 'general' | null>(null);
  const [focusMenuOpen, setFocusMenuOpen] = useState(false);
  const [morph, setMorph] = useState<MorphState | null>(null);
  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('disconnected');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const focusMenuRef = useRef<HTMLDivElement | null>(null);
  const morphTimerRef = useRef<number | null>(null);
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
    const saved = await window.lockin.setSyncConfig(next);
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
            const applied = await window.lockin.applySyncedState(pushed.data.state);
            lastSyncedFingerprintRef.current = stateSyncFingerprint(applied);
            lastCountersFingerprintRef.current = stateCountersFingerprint(applied);
            setState(applied);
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
          const applied = await window.lockin.applySyncedState(pulled.data.state);
          lastSyncedFingerprintRef.current = stateSyncFingerprint(applied);
          lastCountersFingerprintRef.current = stateCountersFingerprint(applied);
          setState(applied);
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
    [persistSyncConfig],
  );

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
    void (async () => {
      const [initial, cfg] = await Promise.all([
        window.lockin.getState(),
        window.lockin.getSyncConfig(),
      ]);
      if (!mounted) return;
      setState(initial);
      setSyncConfig(cfg);
      syncConfigRef.current = cfg;
      stateRef.current = initial;
      lastSyncedFingerprintRef.current = stateSyncFingerprint(initial);
      lastCountersFingerprintRef.current = stateCountersFingerprint(initial);
      if (cfg.sessionToken) {
        void runSyncCycle(false, { overrideConfig: cfg });
      }
    })();
    const unsubscribe = window.lockin.onStateUpdate(next => {
      if (mounted) setState(next);
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [runSyncCycle]);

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

  const handleToggleTimer = async () => {
    if (state.timer.running) {
      setState(await window.lockin.pauseTimer());
    } else {
      setState(await window.lockin.startTimer());
    }
  };

  const handleSetViewMode = async (mode: ViewMode, compactStartH = 56) => {
    if (morphTimerRef.current) {
      window.clearTimeout(morphTimerRef.current);
      morphTimerRef.current = null;
    }
    // Always anchor morph to top-left so Windows DWM DirectComposition swapchain origin
    // stays pixel-locked (SWP_NOMOVE) with zero 1-frame crop/jump glitch on resize.
    const corner: CornerAnchor = 'top-left';

    if (mode !== 'full') {
      // Full -> Compact: morph shared container into top-left (4,4,336,56), then trim HWND with SWP_NOMOVE
      const fullW = Math.max(360, window.innerWidth || 420);
      const fullH = Math.max(460, window.innerHeight || 680);
      setFocusMenuOpen(false);
      setSettingsTab(null);
      setMorph({
        direction: 'to-compact',
        stage: 'start',
        corner,
        fullW,
        fullH,
        compactH: 56,
      });

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setMorph(prev => (prev ? { ...prev, stage: 'animating' } : null));

          // Start completion timer AFTER animating actually begins so the 255ms transition finishes 100%
          morphTimerRef.current = window.setTimeout(() => {
            morphTimerRef.current = null;
            void (async () => {
              let finished = false;
              const finishCollapse = () => {
                if (finished) return;
                finished = true;
                window.removeEventListener('resize', onShrinkResize);
                if (morphTimerRef.current) {
                  window.clearTimeout(morphTimerRef.current);
                  morphTimerRef.current = null;
                }
                setMorph(null);
              };
              const onShrinkResize = () => {
                if (window.innerHeight <= 110) {
                  finishCollapse();
                }
              };
              window.addEventListener('resize', onShrinkResize);
              morphTimerRef.current = window.setTimeout(finishCollapse, 90);

              const next = await window.lockin.setViewMode(mode);
              setState(next);
              if (window.innerHeight <= 110) {
                finishCollapse();
              }
            })();
          }, 275);
        });
      });
    } else {
      // Compact -> Full: keep pill locked at top-left (4,4), expand transparent HWND with SWP_NOMOVE, then unfold
      const startH = Math.max(56, compactStartH);
      setMorph({
        direction: 'to-full',
        stage: 'start',
        corner,
        fullW: 420,
        fullH: 680,
        compactH: startH,
      });

      const next = await window.lockin.setViewMode('full');
      setState(next);

      let started = false;
      const beginExpand = () => {
        if (started) return;
        started = true;
        window.removeEventListener('resize', onWinResize);
        const targetW = Math.max(360, window.innerWidth || 420);
        const targetH = Math.max(460, window.innerHeight || 680);
        setMorph(prev => (prev ? { ...prev, fullW: targetW, fullH: targetH } : null));
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            setMorph(prev => (prev ? { ...prev, stage: 'animating' } : null));
            morphTimerRef.current = window.setTimeout(() => {
              morphTimerRef.current = null;
              setMorph(null);
            }, 280);
          });
        });
      };

      const onWinResize = () => {
        if (window.innerHeight >= 360) {
          beginExpand();
        }
      };

      if (window.innerHeight >= 360) {
        beginExpand();
      } else {
        window.addEventListener('resize', onWinResize);
        morphTimerRef.current = window.setTimeout(beginExpand, 55);
      }
    }
  };

  const isCompact =
    (state.settings.viewMode && state.settings.viewMode !== 'full') || state.settings.compactMode;

  if (isCompact && !morph) {
    return (
      <CompactChecklist
        state={state}
        onExpand={currentCardH => handleSetViewMode('full', currentCardH)}
        onToggleTimer={handleToggleTimer}
        onFocusTask={async taskId => {
          setState(await window.lockin.startTimer({ taskId }));
        }}
        onCompleteTask={async taskId => {
          setState(await window.lockin.updateTask(taskId, { completed: true }));
        }}
        onTogglePin={async () => {
          setState(
            await window.lockin.updateSettings({ alwaysOnTop: !state.settings.alwaysOnTop }),
          );
        }}
        onHideToTray={() => window.lockin.minimizeToTray()}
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
                const next = await window.lockin.updateSettings({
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
            onClick={() => void window.lockin.minimizeToTray()}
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
                        const next = await window.lockin.setTimerConfig({ activeTaskId: t.id });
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
                setState(await window.lockin.addTask({ title, tag }));
              }}
              onUpdateTask={async (id, patch) => {
                setState(await window.lockin.updateTask(id, patch));
              }}
              onDeleteTask={async id => {
                setState(await window.lockin.deleteTask(id));
              }}
              onReorderTask={async (id, dir) => {
                setState(await window.lockin.reorderTask(id, dir));
              }}
              onReorderList={async orderedIds => {
                setState(await window.lockin.reorderTasksList(orderedIds));
              }}
              onFocusTask={async taskId => {
                setState(await window.lockin.startTimer({ taskId }));
              }}
              onPauseTimer={async () => {
                setState(await window.lockin.pauseTimer());
              }}
            />
          )}

          {tab === 'focus' && (
            <FocusView
              state={state}
              onStart={async () => setState(await window.lockin.startTimer())}
              onPause={async () => setState(await window.lockin.pauseTimer())}
              onStopAndLog={async () => setState(await window.lockin.stopAndLogTimer())}
              onReset={async () => setState(await window.lockin.resetTimer())}
              onConfig={async patch => setState(await window.lockin.setTimerConfig(patch))}
            />
          )}

          {tab === 'guard' && (
            <GuardView
              state={state}
              onError={text => setToast({ kind: 'error', text })}
              onInfo={text => setToast({ kind: 'info', text })}
              onAddApp={async payload => {
                const res = await window.lockin.addGuardedApp(payload);
                setState(res.state);
                if (!res.ok && res.error) {
                  setToast({ kind: 'error', text: res.error });
                  return false;
                }
                return true;
              }}
              onUpdateApp={async (id, patch) => {
                const res = await window.lockin.updateGuardedApp(id, patch);
                setState(res.state);
                if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
              }}
              onDeleteApp={async id => {
                const res = await window.lockin.deleteGuardedApp(id);
                setState(res.state);
                if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
              }}
              onAddSite={async payload => {
                const res = await window.lockin.addGuardedSite(payload);
                setState(res.state);
                if (!res.ok && res.error) {
                  setToast({ kind: 'error', text: res.error });
                  return false;
                }
                return true;
              }}
              onUpdateSite={async (id, patch) => {
                const res = await window.lockin.updateGuardedSite(id, patch);
                setState(res.state);
                if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
              }}
              onDeleteSite={async id => {
                const res = await window.lockin.deleteGuardedSite(id);
                setState(res.state);
                if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
              }}
              onSyncHosts={async mode => {
                const res = await window.lockin.syncHostsBlock(mode);
                setState(res.state);
                if (!res.ok && res.error) {
                  setToast({ kind: 'error', text: res.error });
                } else if (res.message) {
                  setToast({ kind: 'info', text: res.message });
                }
              }}
              onStartLockdown={async (durationMinutes, strictMode) => {
                setState(await window.lockin.startLockdown({ durationMinutes, strictMode }));
              }}
              onStopLockdown={async emergencyOverride => {
                const res = await window.lockin.stopLockdown({ emergencyOverride });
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
          onUpdate={async patch => setState(await window.lockin.updateSettings(patch))}
          onOpenDataFolder={() => window.lockin.openDataFolder()}
          onAuth={async (mode, serverUrl, email, password) => {
            const base = syncConfig ?? (await window.lockin.getSyncConfig());
            const res = await authenticateDesktop(mode, base, serverUrl, email, password);
            if (!res.ok) return res.error;
            const saved = await persistSyncConfig(res.config);
            await runSyncCycle(false, { overrideConfig: saved });
            setToast({ kind: 'info', text: `Signed in as ${saved.email ?? email}` });
            return null;
          }}
          onSyncNow={async () => {
            await runSyncCycle(true);
          }}
          onSignOut={async () => {
            if (!syncConfig) return;
            const cleared = await logoutDesktop(syncConfig);
            await persistSyncConfig(cleared);
            setSyncStatus('disconnected');
            setSyncError(null);
            setToast({ kind: 'info', text: 'Signed out of Cloud Sync.' });
          }}
          onQuit={async () => {
            const res = await window.lockin.quitApp(false);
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
