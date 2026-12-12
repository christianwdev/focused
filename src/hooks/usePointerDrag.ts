import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import type { TaskItem, TaskPatch } from '../../shared/types';

const DRAG_ACTIVATION_PX = 5;
const CLICK_SUPPRESS_MS = 180;

export interface FloatingDragState {
  task: TaskItem;
  originIndex: number;
  targetIndex: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  tilt: number;
  offsetX: number;
  offsetY: number;
  x: number;
  y: number;
  width: number;
  height: number;
  active: boolean; // flips true once pointer moves > 5px
}

interface UsePointerDragOptions {
  activeTasks: TaskItem[];
  holdDrop?: boolean;
  completingIds: Record<string, boolean>;
  editingTaskId: string | null;
  onUpdateTask: (id: string, patch: TaskPatch) => Promise<void>;
  onReorderList: (orderedIds: string[]) => Promise<void>;
}

function findTargetIndex(
  others: TaskItem[],
  rowRefs: Record<string, HTMLDivElement | null>,
  centerY: number,
): number {
  for (let i = 0; i < others.length; i++) {
    const other = others[i];

    if (!other) continue;
    const el = rowRefs[other.id];

    if (!el) continue;
    const rect = el.getBoundingClientRect();

    if (centerY < rect.top + rect.height / 2) {
      return i;
    }
  }

  return others.length;
}

function dragTilt(cur: FloatingDragState, e: PointerEvent) {
  const vx = e.clientX - cur.lastX;
  const vy = e.clientY - cur.lastY;
  const rawTilt = 1.6 + vx * 0.24 + vy * 0.05;
  const clampedTilt = Math.max(-5.5, Math.min(5.5, rawTilt));

  return cur.tilt * 0.72 + clampedTilt * 0.28;
}

function projectOrder(tasks: TaskItem[], move: FloatingDragState | null) {
  if (!move) return tasks;
  const item = tasks.find(t => t.id === move.task.id);

  if (!item) return tasks;
  const copy = tasks.filter(t => t.id !== item.id);
  copy.splice(move.targetIndex, 0, item);

  return copy;
}

export function usePointerDrag({
  activeTasks,
  holdDrop = false,
  completingIds,
  editingTaskId,
  onUpdateTask,
  onReorderList,
}: UsePointerDragOptions) {
  const [drag, setDrag] = useState<FloatingDragState | null>(null);
  const [pendingDrop, setPendingDrop] = useState<FloatingDragState | null>(null);
  const dragRef = useRef<FloatingDragState | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const isDragging = drag !== null;

  const displayedActiveTasks = useMemo(
    () => projectOrder(activeTasks, drag?.active ? drag : pendingDrop),
    [activeTasks, drag, pendingDrop],
  );

  const cancelDrag = useCallback(() => {
    if (dragRef.current) {
      dragRef.current = null;
      setDrag(null);
    }
  }, []);

  useEffect(() => {
    if (!isDragging) return undefined;

    const onPointerMove = (e: PointerEvent) => {
      const cur = dragRef.current;

      if (!cur) return;

      const dx = e.clientX - cur.startX;
      const dy = e.clientY - cur.startY;
      const nowActive = cur.active || Math.hypot(dx, dy) > DRAG_ACTIVATION_PX;

      if (!nowActive) return;

      const nextX = e.clientX - cur.offsetX;
      const nextY = e.clientY - cur.offsetY;
      const centerY = nextY + cur.height / 2;

      const others = activeTasks.filter(t => t.id !== cur.task.id);
      const nextTarget = findTargetIndex(others, rowRefs.current, centerY);

      const updated: FloatingDragState = {
        ...cur,
        active: true,
        lastX: e.clientX,
        lastY: e.clientY,
        tilt: dragTilt(cur, e),
        x: nextX,
        y: nextY,
        targetIndex: nextTarget,
      };

      dragRef.current = updated;
      setDrag(updated);
    };

    const onPointerUp = () => {
      const cur = dragRef.current;
      dragRef.current = null;
      setDrag(null);

      if (!cur?.active || !activeTasks.some(task => task.id === cur.task.id)) return;

      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS;

      if (cur.targetIndex !== cur.originIndex) {
        const without = activeTasks.filter(t => t.id !== cur.task.id);
        const clamped = Math.max(0, Math.min(without.length, cur.targetIndex));
        const neighbor = without[clamped] ?? without[clamped - 1];
        const nextIds = without.map(t => t.id);
        nextIds.splice(clamped, 0, cur.task.id);

        const persistReorder = async () => {
          if (neighbor && cur.task.pinned !== neighbor.pinned) {
            await onUpdateTask(cur.task.id, { pinned: neighbor.pinned });
          }

          await onReorderList(nextIds);
        };

        // Keep the gap in place across the native pin and reorder responses.
        if (holdDrop) setPendingDrop(cur);

        persistReorder()
          .catch(console.error)
          .finally(() => {
            if (holdDrop) setPendingDrop(previous => (previous === cur ? null : previous));
          });
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', cancelDrag);
    window.addEventListener('blur', cancelDrag);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', cancelDrag);
      window.removeEventListener('blur', cancelDrag);
    };
  }, [isDragging, activeTasks, holdDrop, onReorderList, onUpdateTask, cancelDrag]);

  const startPointerDrag = (e: React.PointerEvent<HTMLElement>, task: TaskItem, index: number) => {
    if (e.button !== 0 || task.completed || completingIds[task.id] || editingTaskId === task.id) {
      return;
    }

    if (
      e.target instanceof Element &&
      e.target.closest(
        'button:not([data-drag-title]), input, textarea, select, .inline-substeps-tree',
      )
    ) {
      return;
    }

    const rowEl = rowRefs.current[task.id];

    if (!rowEl) return;

    if (e.nativeEvent.isTrusted) {
      const title = e.target instanceof Element ? e.target.closest('[data-drag-title]') : null;
      (title ?? e.currentTarget).setPointerCapture(e.pointerId);
    }

    const rect = rowEl.getBoundingClientRect();

    const initial: FloatingDragState = {
      task,
      originIndex: index,
      targetIndex: index,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      tilt: 1.8,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
      active: false,
    };

    dragRef.current = initial;
    setDrag(initial);
  };

  return {
    drag,
    displayedActiveTasks,
    rowRefs,
    suppressClickUntilRef,
    startPointerDrag,
    cancelDrag,
  };
}
