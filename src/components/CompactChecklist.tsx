import { useEffect, useRef, useState } from 'react';
import type { AppState, TaskItem } from '../../shared/types';
import { getTodayKey } from '../utils/format';
import { compareOpenTasks, getModeClass } from '../utils/tasks';
import { MiniHeroBar } from './compact/MiniHeroBar';
import { MiniQueueDrawer } from './compact/MiniQueueDrawer';

const DRAWER_CLOSE_DELAY_MS = 205;
const COMPLETE_ANIMATION_MS = 500;
const DEFAULT_MINI_HEIGHT_PX = 56;
const SECONDS_PER_MINUTE = 60;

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

export function CompactChecklist({
  state,
  onExpand,
  onSetMiniExpanded,
  onToggleTimer,
  onFocusTask,
  onCompleteTask,
  onTogglePin,
  onHideToTray,
}: CompactChecklistProps) {
  const [queueOpen, setQueueOpen] = useState(false);
  const [drawerOpened, setDrawerOpened] = useState(false);
  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>({});
  const timersRef = useRef<Record<string, number>>({});
  const cardRef = useRef<HTMLDivElement | null>(null);
  const didSyncRef = useRef(false);

  useEffect(() => {
    const timers = timersRef.current;

    return () => {
      Object.values(timers).forEach(t => window.clearTimeout(t));
    };
  }, []);

  const openTasks = state.tasks.filter(t => !t.completed).toSorted(compareOpenTasks);
  const activeTask = openTasks.find(t => t.id === state.timer.activeTaskId) ?? openTasks[0] ?? null;
  const upNextTasks = activeTask ? openTasks.filter(t => t.id !== activeTask.id) : [];

  const effectiveOpen = queueOpen && upNextTasks.length > 0;
  const drawerVisible = effectiveOpen && drawerOpened;

  useEffect(() => {
    if (!didSyncRef.current) {
      didSyncRef.current = true;

      if (!effectiveOpen) return undefined;
    }

    if (effectiveOpen) {
      onSetMiniExpanded(true).catch(console.error);
      const raf = window.requestAnimationFrame(() => setDrawerOpened(true));

      return () => window.cancelAnimationFrame(raf);
    }

    const id = window.setTimeout(() => {
      setDrawerOpened(false);
      onSetMiniExpanded(false).catch(console.error);
    }, DRAWER_CLOSE_DELAY_MS);

    return () => window.clearTimeout(id);
  }, [effectiveOpen, onSetMiniExpanded]);

  const handleCheck = (task: TaskItem) => {
    if (completingIds[task.id]) return;

    setCompletingIds(prev => ({ ...prev, [task.id]: true }));

    timersRef.current[task.id] = window.setTimeout(() => {
      delete timersRef.current[task.id];

      onCompleteTask(task.id)
        .catch(console.error)
        .finally(() => {
          setCompletingIds(prev => {
            const next = { ...prev };
            delete next[task.id];

            return next;
          });
        });
    }, COMPLETE_ANIMATION_MS);
  };

  const todayWorked = state.dailyStats[getTodayKey()]?.workedSeconds ?? 0;

  const remainingSeconds =
    state.timer.mode === 'focus'
      ? Math.max(0, state.timer.targetSeconds - state.timer.elapsedSeconds)
      : state.timer.elapsedSeconds;

  const dailyGoalSeconds = Math.max(
    SECONDS_PER_MINUTE,
    state.settings.dailyGoalMinutes * SECONDS_PER_MINUTE,
  );

  const progressPct =
    state.timer.mode === 'focus' && state.timer.targetSeconds > 0
      ? Math.min(100, (state.timer.elapsedSeconds / state.timer.targetSeconds) * 100)
      : Math.min(100, (todayWorked / dailyGoalSeconds) * 100);

  const triggerExpand = () => {
    const height = cardRef.current?.getBoundingClientRect().height;
    onExpand(height ? Math.round(height) : DEFAULT_MINI_HEIGHT_PX).catch(console.error);
  };

  const modeClass = getModeClass(state.lockdown.active, state.timer.running);
  const activeCompleting = activeTask ? (completingIds[activeTask.id] ?? false) : false;

  return (
    <div className="hud-mini-frame">
      <div ref={cardRef} className={`hud-mini-card ${modeClass} ${drawerVisible ? 'is-open' : ''}`}>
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
          open={drawerVisible}
          completingIds={completingIds}
          onFocusTask={onFocusTask}
          onCompleteTask={handleCheck}
        />
      </div>
    </div>
  );
}
