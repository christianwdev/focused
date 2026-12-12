import { Pin, PinOff, Maximize2 } from 'lucide-react';
import { useActionMenu } from './ActionMenu';
import { useEffect, useRef, useState } from 'react';
import type { TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { getTodayKey } from '../utils/format';
import { getModeClass } from '../utils/tasks';
import { MiniHeroBar } from './compact/MiniHeroBar';
import { usePendingEdits } from '../hooks/usePendingEdits';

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
  const edits = usePendingEdits();
  const cardRef = useRef<HTMLDivElement | null>(null);

  const menu = useActionMenu();

  const activeTask =
    state.tasks.find(t => !t.completed && t.id === state.timer.activeTaskId) ?? null;

  const upNextTasks = openTasks.filter(t => t.id !== activeTask?.id);

  const effectiveOpen = miniDrawerOpen && upNextTasks.length > 0;

  useEffect(() => {
    if (miniDrawerOpen && upNextTasks.length === 0) {
      onSetMiniExpanded(false).catch(console.error);
    }
  }, [miniDrawerOpen, upNextTasks.length, onSetMiniExpanded]);

  const handleCheck = (task: TaskItem) => {
    if (completingIds[task.id]) return;

    setCompletingIds(prev => ({ ...prev, [task.id]: true }));

    edits.schedule(task.id, COMPLETE_ANIMATION_MS, () => {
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
    });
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
    <div
      className="hud-mini-frame"
      onContextMenu={e =>
        menu(e, [
          { label: 'Expand', icon: Maximize2, run: triggerExpand },
          {
            label: state.settings.alwaysOnTop ? 'Unpin' : 'Pin',
            icon: state.settings.alwaysOnTop ? PinOff : Pin,
            run: () => actions.updateSettings({ alwaysOnTop: !state.settings.alwaysOnTop }),
          },
        ])
      }
    >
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
