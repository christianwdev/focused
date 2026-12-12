import type { AppState, TaskItem } from '../../shared/types';

export function projectTasks(state: AppState) {
  return state.tasks.filter(task => (task.projectId ?? '') === state.selectedProjectId);
}

export function compareOpenTasks(a: TaskItem, b: TaskItem): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;

  return a.order - b.order;
}

export function getModeClass(locked: boolean, running: boolean): string {
  if (locked) return 'lockdown-mode';

  if (running) return 'focus-mode';

  return '';
}

export function getMiniProgressColor(locked: boolean, running: boolean): string {
  if (locked) return 'var(--crimson)';

  if (running) return 'var(--mint)';

  return 'rgba(255,255,255,0.24)';
}

export const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function repeatMask(task: TaskItem) {
  return task.daily ? 127 : (task.repeatDays ?? 0);
}

export function repeatLabel(days: number) {
  if (days === 127) return 'Daily';

  if (days === 31) return 'Weekdays';

  if (days === 96) return 'Weekends';

  return WEEK.filter((_, i) => (days & (1 << i)) !== 0).join(', ');
}
