import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppState, TaskItem } from '../../shared/types';
import { getTodayKey } from '../utils/format';
import { MiniHeroBar } from './compact/MiniHeroBar';
import { MiniQueueDrawer } from './compact/MiniQueueDrawer';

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

function compareOpenTasks(a: TaskItem, b: TaskItem): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return a.order - b.order;
}

function getCardModeClass(locked: boolean, running: boolean): string {
  if (locked) return 'lockdown-mode';
  if (running) return 'focus-mode';
  return '';
}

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
  const didSyncRef = useRef(false);

  useEffect(() => {
    return () => {
      Object.values(timersRef.current).forEach(t => window.clearTimeout(t));
    };
  }, []);

  const openTasks = useMemo(
    () => state.tasks.filter(t => !t.completed).toSorted(compareOpenTasks),
    [state.tasks],
  );

  const activeTask = openTasks.find(t => t.id === state.timer.activeTaskId) ?? openTasks[0] ?? null;
  const upNextTasks = useMemo(
    () => (activeTask ? openTasks.filter(t => t.id !== activeTask.id) : []),
    [openTasks, activeTask],
  );

  const effectiveOpen = queueOpen && upNextTasks.length > 0;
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

  const handleCheck = (task: TaskItem) => {
    if (completingIds[task.id]) return;
    setCompletingIds(prev => ({ ...prev, [task.id]: true }));
    timersRef.current[task.id] = window.setTimeout(() => {
      delete timersRef.current[task.id];
      void onCompleteTask(task.id).finally(() => {
        setCompletingIds(prev => {
          const next = { ...prev };
          delete next[task.id];
          return next;
        });
      });
    }, 500);
  };

  const todayWorked = state.dailyStats[getTodayKey()]?.workedSeconds ?? 0;
  const remainingSeconds =
    state.timer.mode === 'focus'
      ? Math.max(0, state.timer.targetSeconds - state.timer.elapsedSeconds)
      : state.timer.elapsedSeconds;

  const progressPct =
    state.timer.mode === 'focus' && state.timer.targetSeconds > 0
      ? Math.min(100, (state.timer.elapsedSeconds / state.timer.targetSeconds) * 100)
      : Math.min(100, (todayWorked / Math.max(60, state.settings.dailyGoalMinutes * 60)) * 100);

  const triggerExpand = () => {
    const height = cardRef.current?.getBoundingClientRect().height;
    void onExpand(height ? Math.round(height) : 56);
  };

  const modeClass = getCardModeClass(state.lockdown.active, state.timer.running);
  const activeCompleting = activeTask ? (completingIds[activeTask.id] ?? false) : false;

  return (
    <div className="hud-mini-frame">
      <div
        ref={cardRef}
        className={`hud-mini-card ${modeClass} ${drawerVisualOpen ? 'is-open' : ''}`}
      >
        <MiniHeroBar
          activeTask={activeTask}
          activeCompleting={activeCompleting}
          upNextCount={upNextTasks.length}
          drawerOpen={effectiveOpen}
          alwaysOnTop={state.settings.alwaysOnTop}
          locked={state.lockdown.active}
          running={state.timer.running}
          remainingSeconds={remainingSeconds}
          progressPct={progressPct}
          onCompleteActive={handleCheck}
          onTogglePin={onTogglePin}
          onExpand={triggerExpand}
          onHideToTray={onHideToTray}
          onToggleTimer={onToggleTimer}
          onToggleDrawer={() => setQueueOpen(prev => !prev)}
        />

        <MiniQueueDrawer
          tasks={upNextTasks}
          open={drawerVisualOpen}
          completingIds={completingIds}
          onFocusTask={onFocusTask}
          onCompleteTask={handleCheck}
        />
      </div>
    </div>
  );
};
