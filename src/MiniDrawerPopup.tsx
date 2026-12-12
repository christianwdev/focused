import { useEffect, useRef, useState } from 'react';
import type { AppState, MiniPlacement, TaskItem } from '../shared/types';
import { getFocusedApi } from './bridge/focusedApi';
import { MiniQueueDrawer } from './components/compact/MiniQueueDrawer';
import { compareOpenTasks, getModeClass } from './utils/tasks';
import { usePendingEdits } from './hooks/usePendingEdits';

const COMPLETE_ANIMATION_MS = 500;

export function MiniDrawerPopup() {
  const [state, setState] = useState<AppState | null>(null);
  const [visible, setVisible] = useState(false);
  const [direction, setDirection] = useState<MiniPlacement>('down');
  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>({});
  const edits = usePendingEdits();
  const openRafRef = useRef(0);

  useEffect(() => {
    let mounted = true;
    const api = getFocusedApi();

    async function loadInitial() {
      const [initial, placement] = await Promise.all([api.getState(), api.getMiniPlacement()]);

      if (!mounted) return;
      setState(initial);
      setDirection(placement);
    }

    loadInitial().catch(console.error);

    const unsubscribeState = api.onStateUpdate(next => {
      if (mounted) setState(next);
    });

    const unsubscribeDrawer = api.onMiniDrawerState(payload => {
      if (!mounted) return;

      if (openRafRef.current) {
        window.cancelAnimationFrame(openRafRef.current);
        openRafRef.current = 0;
      }

      setDirection(payload.direction);

      if (payload.open) {
        openRafRef.current = window.requestAnimationFrame(() => {
          openRafRef.current = window.requestAnimationFrame(() => {
            openRafRef.current = 0;

            if (mounted) setVisible(true);
          });
        });
      } else {
        setVisible(false);
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        api.setMiniExpanded(false).catch(console.error);
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => {
      mounted = false;
      unsubscribeState();
      unsubscribeDrawer();
      window.removeEventListener('keydown', onKeyDown);

      if (openRafRef.current) window.cancelAnimationFrame(openRafRef.current);
    };
  }, []);

  if (!state) return null;

  const openTasks = state.tasks.filter(t => !t.completed).toSorted(compareOpenTasks);
  const activeTask = openTasks.find(t => t.id === state.timer.activeTaskId) ?? openTasks[0] ?? null;
  const upNextTasks = activeTask ? openTasks.filter(t => t.id !== activeTask.id) : [];

  const handleFocusTask = async (taskId: string) => {
    const next = await getFocusedApi().startTimer({ taskId });
    setState(next);
  };

  const handleCheck = (task: TaskItem) => {
    if (completingIds[task.id]) return;

    setCompletingIds(prev => ({ ...prev, [task.id]: true }));

    async function completeTask() {
      try {
        const next = await getFocusedApi().updateTask(task.id, { completed: true });
        setState(next);
      } finally {
        setCompletingIds(prev => {
          const next = { ...prev };
          delete next[task.id];

          return next;
        });
      }
    }

    edits.schedule(task.id, COMPLETE_ANIMATION_MS, () => {
      completeTask().catch(console.error);
    });
  };

  const modeClass = getModeClass(state.lockdown.active, state.timer.running);
  const openUp = direction === 'up';

  return (
    <div className={`mini-popup-stage ${openUp ? 'open-up' : 'open-down'}`}>
      <div
        key={direction}
        className={`mini-popup-card ${modeClass} ${openUp ? 'open-up' : 'open-down'} ${
          visible && upNextTasks.length > 0 ? 'is-open' : ''
        }`}
      >
        <MiniQueueDrawer
          tasks={upNextTasks}
          open={upNextTasks.length > 0}
          completingIds={completingIds}
          onFocusTask={handleFocusTask}
          onCompleteTask={handleCheck}
        />
      </div>
    </div>
  );
}
