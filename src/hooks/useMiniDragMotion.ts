import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { TaskItem } from '../../shared/types';
import type { FloatingDragState } from './usePointerDrag';

type Slots = RefObject<Record<string, HTMLDivElement | null>>;

// Keep the pointer-capturing element mounted. Only the slots change flex order,
// so hit testing never measures a neighbor in the middle of its animation.
export function useMiniDragMotion(tasks: TaskItem[], slots: Slots, drag: FloatingDragState | null) {
  const previous = useRef(new Map<string, number>());
  const positions = new Map(tasks.map((task, i) => [task.id, i]));

  useLayoutEffect(() => {
    const before = previous.current;
    const after = new Map<string, number>();
    previous.current = after;

    if (!drag && before.size === 0) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const active = drag?.active ? drag : null;

    for (const task of tasks) {
      const slot = slots.current?.[task.id];
      const row = slot?.firstElementChild;

      if (!slot || !(row instanceof HTMLElement)) continue;

      const top = slot.offsetTop;
      const start = before.get(task.id) ?? top;

      if (active && task.id === active.task.id) {
        const bounds = slot.parentElement?.getBoundingClientRect();

        const y = bounds
          ? Math.max(bounds.top, Math.min(active.y, bounds.bottom - active.height))
          : active.y;

        const dy = y - slot.getBoundingClientRect().top;
        row.style.setProperty('translate', '0 ' + String(dy) + 'px');
        row.style.setProperty('rotate', reduced ? '' : String(active.tilt * 0.25) + 'deg');
        after.set(task.id, top + dy);
        continue;
      }

      row.style.removeProperty('translate');
      row.style.removeProperty('rotate');

      if (drag) after.set(task.id, top);
      const distance = start - top;

      if (!reduced && Math.abs(distance) > 0.5) {
        row.animate(
          [{ transform: 'translateY(' + String(distance) + 'px)' }, { transform: 'translateY(0)' }],
          {
            id: 'queue-slide',
            duration: 175,
            easing: 'cubic-bezier(0.2,0.8,0.25,1)',
            composite: 'add',
          },
        );
      }
    }
  }, [tasks, drag, slots]);

  return positions;
}
