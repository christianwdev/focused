import { useEffect, useRef, useState } from 'react';
import type { TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { getTodayKey } from '../utils/format';
import { getModeClass } from '../utils/tasks';
import { MiniHeroBar } from './compact/MiniHeroBar';

const COMPLETE_ANIMATION_MS = 500;
const DEFAULT_MINI_HEIGHT_PX = 56;
const SECONDS_PER_MINUTE = 60;

export function CompactChecklist() {
  const {
    state,
    openTasks,
    actions,
    miniPlacement,
    miniDrawerOpen,
    onToggleTimer,
    onSetViewMode,
    onSetMiniExpanded,
  } = useFocused();

  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>({});
  const timersRef = useRef<Record<string, number>>({});
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timers = timersRef.current;

    return () => {
      Object.values(timers).forEach(t => window.clearTimeout(t));
    };
  }, []);

  const activeTask = openTasks.find(t => t.id === state.timer.activeTaskId) ?? openTasks[0] ?? null;
  const upNextTasks = activeTask ? openTasks.filter(t => t.id !== activeTask.id) : [];

  const effectiveOpen = miniDrawerOpen && upNextTasks.length > 0;

  useEffect(() => {
    if (miniDrawerOpen && upNextTasks.length === 0) {
      onSetMiniExpanded(false).catch(console.error);
    }
  }, [miniDrawerOpen, upNextTasks.length, onSetMiniExpanded]);

  const handleCheck = (task: TaskItem) => {
    if (completingIds[task.id]) return;

    setCompletingIds(prev => ({ ...prev, [task.id]: true }));

    timersRef.current[task.id] = window.setTimeout(() => {
      delete timersRef.current[task.id];

      actions
        .updateTask(task.id, { completed: true })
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

    onSetViewMode('full', height ? Math.round(height) : DEFAULT_MINI_HEIGHT_PX).catch(
      console.error,
    );
  };

  const handleToggleDrawer = () => {
    if (upNextTasks.length === 0) return;
    onSetMiniExpanded(!effectiveOpen).catch(console.error);
  };

  const modeClass = getModeClass(state.lockdown.active, state.timer.running);
  const activeCompleting = activeTask ? (completingIds[activeTask.id] ?? false) : false;
  const openUp = miniPlacement === 'up';

  let drawerAttachClass = '';

  if (effectiveOpen) {
    drawerAttachClass = openUp ? 'drawer-open-up' : 'drawer-open-down';
  }

  return (
    <div className="hud-mini-frame">
      <div ref={cardRef} className={`hud-mini-card ${modeClass} ${drawerAttachClass}`}>
        <MiniHeroBar
          activeTask={activeTask}
          activeCompleting={activeCompleting}
          upNextCount={upNextTasks.length}
          drawerOpen={effectiveOpen}
          openUp={openUp}
          remainingSeconds={remainingSeconds}
          progressPct={progressPct}
          onCompleteActive={handleCheck}
          onExpand={triggerExpand}
          onToggleTimer={onToggleTimer}
          onToggleDrawer={handleToggleDrawer}
        />
      </div>
    </div>
  );
}
