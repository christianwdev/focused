import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Maximize2,
  Minus,
  Pause,
  Pin,
  PinOff,
  Play,
  ShieldAlert,
} from 'lucide-react';
import type { AppState, TaskItem } from '../../shared/types';
import { formatClock, getTodayKey } from '../utils/format';
import { getTagColor } from '../utils/tags';

interface CompactChecklistProps {
  state: AppState;
  onExpand: (currentCardH?: number) => Promise<void>;
  onSetMiniExpanded: (expanded: boolean) => Promise<void>;
  onToggleTimer: () => Promise<void>;
  onFocusTask: (taskId: string) => Promise<void>;
  onCompleteTask: (taskId: string) => Promise<void>;
  onTogglePin: () => Promise<void>;
  onHideToTray: () => Promise<void>;
}

type SparkStyle = React.CSSProperties & { '--a': string };

export const CompactChecklist: React.FC<CompactChecklistProps> = ({
  state,
  onExpand,
  onSetMiniExpanded,
  onToggleTimer,
  onFocusTask,
  onCompleteTask,
  onTogglePin,
  onHideToTray,
}) => {
  const [queueOpen, setQueueOpen] = useState(false);
  const [drawerVisualOpen, setDrawerVisualOpen] = useState(false);
  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>({});
  const timersRef = useRef<Record<string, number>>({});
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      Object.values(timersRef.current).forEach(t => window.clearTimeout(t));
    };
  }, []);

  const openTasks = useMemo(() => {
    return state.tasks
      .filter(t => !t.completed)
      .toSorted((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return a.order - b.order;
      });
  }, [state.tasks]);

  const activeTask = openTasks.find(t => t.id === state.timer.activeTaskId) ?? openTasks[0] ?? null;

  const upNextTasks = useMemo(() => {
    if (!activeTask) return [];
    return openTasks.filter(t => t.id !== activeTask.id);
  }, [openTasks, activeTask]);

  const effectiveOpen = queueOpen && upNextTasks.length > 0;
  const didSyncRef = useRef(false);
  useEffect(() => {
    if (!didSyncRef.current) {
      didSyncRef.current = true;
      if (!effectiveOpen) return undefined;
    }
    if (effectiveOpen) {
      void onSetMiniExpanded(true);
      const raf = window.requestAnimationFrame(() => setDrawerVisualOpen(true));
      return () => window.cancelAnimationFrame(raf);
    }
    setDrawerVisualOpen(false);
    const id = window.setTimeout(() => {
      void onSetMiniExpanded(false);
    }, 205);
    return () => window.clearTimeout(id);
  }, [effectiveOpen, onSetMiniExpanded]);

  const todayKey = getTodayKey();
  const today = state.dailyStats[todayKey] ?? { workedSeconds: 0 };

  const remaining =
    state.timer.mode === 'focus'
      ? Math.max(0, state.timer.targetSeconds - state.timer.elapsedSeconds)
      : state.timer.elapsedSeconds;

  const progressPct =
    state.timer.mode === 'focus' && state.timer.targetSeconds > 0
      ? Math.min(100, (state.timer.elapsedSeconds / state.timer.targetSeconds) * 100)
      : Math.min(
          100,
          (today.workedSeconds / Math.max(60, state.settings.dailyGoalMinutes * 60)) * 100,
        );

  const locked = state.lockdown.active;
  const running = state.timer.running;

  const handleCheck = (task: TaskItem) => {
    if (completingIds[task.id]) return;
    setCompletingIds(prev => ({ ...prev, [task.id]: true }));
    const timer = window.setTimeout(() => {
      delete timersRef.current[task.id];
      void onCompleteTask(task.id).finally(() => {
        setCompletingIds(prev => {
          const next = { ...prev };
          delete next[task.id];
          return next;
        });
      });
    }, 500);
    timersRef.current[task.id] = timer;
  };

  const activeCompleting = activeTask ? (completingIds[activeTask.id] ?? false) : false;

  const triggerExpand = () => {
    const h = cardRef.current?.getBoundingClientRect().height;
    void onExpand(h ? Math.round(h) : 56);
  };

  return (
    <div className="hud-mini-frame">
      <div
        ref={cardRef}
        className={`hud-mini-card ${locked ? 'lockdown-mode' : running ? 'focus-mode' : ''} ${
          drawerVisualOpen ? 'is-open' : ''
        }`}
      >
        {/* SINGLE-ROW CRISP FLOATING HERO BAR */}
        <div
          className={`mini-hero ${activeCompleting ? 'completing' : ''}`}
          onDoubleClick={e => {
            if (e.target instanceof HTMLElement && e.target.closest('button')) return;
            triggerExpand();
          }}
        >
          <div className="mini-hero-left">
            {activeTask && (
              <div className="check-wrap" style={{ marginTop: 0 }}>
                <button
                  className={`check-ring ${activeCompleting ? 'completing' : ''}`}
                  onClick={() => handleCheck(activeTask)}
                  title="Complete active task"
                >
                  {activeCompleting && <Check size={10} strokeWidth={3} />}
                </button>
                {activeCompleting && (
                  <>
                    <span className="check-ripple" />
                    {[0, 60, 120, 180, 240, 300].map(deg => {
                      const sparkStyle: SparkStyle = { '--a': `${String(deg)}deg` };
                      return <span key={deg} className="check-spark" style={sparkStyle} />;
                    })}
                  </>
                )}
              </div>
            )}

            <div className="mini-hero-text">
              <div className="mini-hero-title" title={activeTask?.title ?? 'All tasks done'}>
                <span className="task-name-wrap">
                  {activeTask ? activeTask.title : 'All tasks complete'}
                </span>
              </div>
              <div className="mini-hero-sub">
                {activeTask?.tag && (
                  <span className="project-dot-label" style={{ fontSize: 10 }}>
                    <span className="p-dot" style={{ background: getTagColor(activeTask.tag) }} />
                    {activeTask.tag}
                  </span>
                )}
                {locked && (
                  <span
                    style={{
                      color: '#fb7185',
                      fontSize: 10,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <ShieldAlert size={9} />
                    Locked
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mini-hero-right">
            {/* Hover-only window controls (cleanly replace clock on hover? No, sit compactly!) */}
            <div className="mini-hover-win">
              <button
                className={`icon-btn mini-win-btn ${state.settings.alwaysOnTop ? 'active' : ''}`}
                onClick={() => void onTogglePin()}
                title={state.settings.alwaysOnTop ? 'Pinned on top' : 'Pin always on top'}
              >
                {state.settings.alwaysOnTop ? <Pin size={11} /> : <PinOff size={11} />}
              </button>
              <button
                className="icon-btn mini-win-btn"
                onClick={triggerExpand}
                title="Expand full HUD"
              >
                <Maximize2 size={11} />
              </button>
              <button
                className="icon-btn mini-win-btn"
                onClick={() => void onHideToTray()}
                title="Hide to tray"
              >
                <Minus size={11} />
              </button>
            </div>

            <span className={`tabular mini-hero-clock ${running ? 'running' : ''}`}>
              {formatClock(remaining)}
            </span>

            <button
              className={`strip-play ${running ? 'running' : ''}`}
              style={{ width: 25, height: 25 }}
              onClick={() => void onToggleTimer()}
              title={running ? 'Pause timer' : 'Start focus'}
            >
              {running ? <Pause size={11} /> : <Play size={11} style={{ marginLeft: 1 }} />}
            </button>

            {upNextTasks.length > 0 && (
              <button
                className={`mini-collapse-btn ${effectiveOpen ? 'open' : ''}`}
                onClick={() => setQueueOpen(prev => !prev)}
                title={
                  effectiveOpen ? 'Hide up-next list' : `Show ${upNextTasks.length} up-next tasks`
                }
              >
                {!effectiveOpen && <span className="tabular">{upNextTasks.length}</span>}
                <ChevronDown size={12} className="mini-chevron" />
              </button>
            )}
          </div>

          <div className="razor-progress">
            <div
              className="razor-progress-fill"
              style={{
                width: `${progressPct}%`,
                background: locked ? '#f43f5e' : running ? '#2dd4a0' : 'rgba(255,255,255,0.24)',
              }}
            />
          </div>
        </div>

        {/* 120FPS GPU-SMOOTH COLLAPSIBLE SCROLLABLE UP-NEXT DRAWER */}
        {upNextTasks.length > 0 && (
          <div className={`mini-drawer-wrap ${drawerVisualOpen ? 'open' : ''}`}>
            <div className="mini-drawer-inner">
              <div className="mini-drawer">
                {upNextTasks.map((task, idx) => {
                  const isCompleting = completingIds[task.id] ?? false;
                  return (
                    <div
                      key={task.id}
                      className={`mini-queue-row ${idx < 2 ? `fade-tier-${idx}` : 'fade-tier-2'} ${
                        isCompleting ? 'completing' : ''
                      }`}
                      onClick={e => {
                        if (e.target instanceof HTMLElement && e.target.closest('button')) return;
                        void onFocusTask(task.id);
                      }}
                      title="Click to focus this task"
                    >
                      <div className="check-wrap" style={{ width: 14, height: 14, marginTop: 0 }}>
                        <button
                          className={`check-ring queue-check ${isCompleting ? 'completing' : ''}`}
                          onClick={() => handleCheck(task)}
                          title="Complete task"
                        >
                          {isCompleting && <Check size={9} strokeWidth={3} />}
                        </button>
                        {isCompleting && (
                          <>
                            <span className="check-ripple" />
                            {[0, 60, 120, 180, 240, 300].map(deg => {
                              const sparkStyle: SparkStyle = { '--a': `${String(deg)}deg` };
                              return <span key={deg} className="check-spark" style={sparkStyle} />;
                            })}
                          </>
                        )}
                      </div>

                      {task.tag && (
                        <span className="p-dot" style={{ background: getTagColor(task.tag) }} />
                      )}

                      <span className="mini-queue-title">
                        <span className="task-name-wrap">{task.title}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
