import { useEffect, useRef, useState } from 'react';
import type { TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { getTodayKey } from '../utils/format';
import { getModeClass } from '../utils/tasks';
import { MiniHeroBar } from './compact/MiniHeroBar';
import { MiniQueueDrawer } from './compact/MiniQueueDrawer';

const DRAWER_CLOSE_DELAY_MS = 205;
const DRAWER_RESIZE_FALLBACK_MS = 65;
const EXPANDED_READY_HEIGHT_PX = 150;
const COMPLETE_ANIMATION_MS = 500;
const DEFAULT_MINI_HEIGHT_PX = 56;
const SECONDS_PER_MINUTE = 60;

export function CompactChecklist() {
  const {
    state,
    openTasks,
    actions,
    miniPlacement,
    onToggleTimer,
    onSetViewMode,
    onSetMiniExpanded,
  } = useFocused();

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
      let started = false;
      let rafId = 0;
      let fallbackId = 0;

      const startOpenTransition = () => {
        if (started) return;
        started = true;
        window.removeEventListener('resize', onExpandResize);

        if (fallbackId) {
          window.clearTimeout(fallbackId);
          fallbackId = 0;
        }

        // Wait one frame after the OS window reaches 220px so bottom-anchored open-up layout
        // commits cleanly before starting the drawer's 0fr -> 1fr CSS grid transition.
        rafId = window.requestAnimationFrame(() => setDrawerOpened(true));
      };

      const onExpandResize = () => {
        if (window.innerHeight >= EXPANDED_READY_HEIGHT_PX) {
          startOpenTransition();
        }
      };

      onSetMiniExpanded(true).catch(console.error);

      if (window.innerHeight >= EXPANDED_READY_HEIGHT_PX) {
        startOpenTransition();
      } else {
        window.addEventListener('resize', onExpandResize);
        fallbackId = window.setTimeout(startOpenTransition, DRAWER_RESIZE_FALLBACK_MS);
      }

      return () => {
        started = true;
        window.removeEventListener('resize', onExpandResize);

        if (fallbackId) window.clearTimeout(fallbackId);

        if (rafId) window.cancelAnimationFrame(rafId);
      };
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

  const modeClass = getModeClass(state.lockdown.active, state.timer.running);
  const activeCompleting = activeTask ? (completingIds[activeTask.id] ?? false) : false;
  const openUp = miniPlacement === 'up';

  return (
    <div className={`hud-mini-frame ${openUp ? 'open-up' : ''}`}>
      <div
        ref={cardRef}
        className={`hud-mini-card ${modeClass} ${openUp ? 'open-up' : ''} ${drawerVisible ? 'is-open' : ''}`}
      >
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
          onToggleDrawer={() => setQueueOpen(prev => !prev)}
        />

        <MiniQueueDrawer
          tasks={upNextTasks}
          open={drawerVisible}
          completingIds={completingIds}
          onFocusTask={actions.startTimer}
          onCompleteTask={handleCheck}
        />
      </div>
    </div>
  );
}
