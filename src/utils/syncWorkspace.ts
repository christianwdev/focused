import type { AppState } from '../../shared/types';

// Leave an old snapshot available for another device to repair if this
// device has only an empty Inbox or lacks any of the remote tasks.
export function canBackfillWorkspace(remote: AppState, local: AppState): boolean {
  if (remote.projects !== undefined) return false;

  const hasMetadata =
    local.projects.some(p => p.id !== '' || p.lists.length > 0) ||
    local.tasks.some(t => Boolean(t.repeatDays || t.todaySeconds));

  if (!hasMetadata) return false;
  const ids = new Set(local.tasks.map(task => task.id));

  return remote.tasks.every(task => ids.has(task.id));
}

// Historical cloud snapshots predate projects and per-task counters. Recover
// only missing fields on known devices. Login resets the revision to zero,
// so switching accounts cannot import metadata from the previous account.
export function recoverWorkspace(remote: AppState, local: AppState, revision: number): AppState {
  if (!revision || remote.projects !== undefined) return remote;
  const prior = new Map(local.tasks.map(t => [t.id, t]));

  const tasks = remote.tasks.map(task => {
    const known = prior.get(task.id);

    if (!known) return task;
    const restored = { ...task, projectId: task.projectId ?? known.projectId ?? '' };

    if (task.todaySeconds === undefined) {
      restored.totalSeconds = Math.max(task.totalSeconds, known.totalSeconds);

      if (!task.daily && task.repeatDays === undefined && known.repeatDays)
        restored.repeatDays = known.repeatDays;

      if (remote.lastActiveDate === local.lastActiveDate)
        restored.todaySeconds = known.todaySeconds ?? 0;
    }

    return restored;
  });

  return { ...remote, projects: local.projects, selectedProjectId: local.selectedProjectId, tasks };
}

// Fail a lossy sync before advancing the revision or applying a merged echo.
export function retainsWorkspace(sent: AppState, saved: AppState): boolean {
  if (
    !Array.isArray(saved?.projects) ||
    !Array.isArray(saved.tasks) ||
    saved.selectedProjectId !== sent.selectedProjectId
  )
    return false;
  const projects = new Map(saved.projects.map(p => [p.id, p]));
  const tasks = new Map(saved.tasks.map(t => [t.id, t]));

  return (
    sent.projects.every(project => {
      const retained = projects.get(project.id);

      return (
        retained?.name === project.name &&
        Array.isArray(retained.lists) &&
        project.lists.every(list => retained.lists.includes(list))
      );
    }) &&
    sent.tasks.every(task => {
      const retained = tasks.get(task.id);

      return (
        retained !== undefined &&
        retained.projectId === task.projectId &&
        (retained.repeatDays ?? 0) === (task.repeatDays ?? 0) &&
        (task.todaySeconds === undefined ||
          (retained.todaySeconds !== undefined &&
            (saved.lastActiveDate !== sent.lastActiveDate ||
              retained.todaySeconds >= task.todaySeconds)))
      );
    })
  );
}
