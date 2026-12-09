import { useEffect, useRef, useState } from 'react';
import type { TaskItem, TaskPatch } from '../../shared/types';

const COMPLETE_ANIMATION_MS = 520;
const DELETE_CONFIRM_TIMEOUT_MS = 3_200;

interface UseChecklistTimersOptions {
  onUpdateTask: (id: string, patch: TaskPatch) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onCloseEditIfMatches: (id: string) => void;
}

export function useChecklistTimers({
  onUpdateTask,
  onDeleteTask,
  onCloseEditIfMatches,
}: UseChecklistTimersOptions) {
  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>({});
  const [completedPulseKey, setCompletedPulseKey] = useState(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const deleteTimerRef = useRef<number | null>(null);
  const timersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const timers = timersRef.current;

    return () => {
      Object.values(timers).forEach(t => window.clearTimeout(t));

      if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
    };
  }, []);

  const toggleComplete = (task: TaskItem) => {
    if (task.completed) {
      onUpdateTask(task.id, { completed: false }).catch(console.error);

      return;
    }

    if (completingIds[task.id]) return;

    onCloseEditIfMatches(task.id);
    setCompletingIds(prev => ({ ...prev, [task.id]: true }));

    timersRef.current[task.id] = window.setTimeout(() => {
      delete timersRef.current[task.id];

      onUpdateTask(task.id, { completed: true })
        .catch(console.error)
        .finally(() => {
          setCompletingIds(prev => {
            const next = { ...prev };
            delete next[task.id];

            return next;
          });

          setCompletedPulseKey(k => k + 1);
        });
    }, COMPLETE_ANIMATION_MS);
  };

  const armDelete = (taskId: string) => {
    if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
    setConfirmDeleteId(taskId);

    deleteTimerRef.current = window.setTimeout(() => {
      deleteTimerRef.current = null;
      setConfirmDeleteId(cur => (cur === taskId ? null : cur));
    }, DELETE_CONFIRM_TIMEOUT_MS);
  };

  const confirmDelete = async (taskId: string) => {
    if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
    setConfirmDeleteId(null);
    await onDeleteTask(taskId);
  };

  return {
    completingIds,
    completedPulseKey,
    confirmDeleteId,
    setConfirmDeleteId,
    toggleComplete,
    armDelete,
    confirmDelete,
  };
}
