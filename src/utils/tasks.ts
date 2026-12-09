import type { TaskItem } from '../../shared/types';

export function compareOpenTasks(a: TaskItem, b: TaskItem): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;

  return a.order - b.order;
}

export function getModeClass(locked: boolean, running: boolean): string {
  if (locked) return 'lockdown-mode';

  if (running) return 'focus-mode';

  return '';
}
