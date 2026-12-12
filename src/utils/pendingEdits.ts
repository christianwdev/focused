// An animation or debounce can delay an edit, but changing views must still commit it.
export function createPendingEdits() {
  const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; commit: () => void }>();

  function cancel(id: string) {
    const entry = pending.get(id);

    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(id);
  }

  function schedule(id: string, delayMs: number, commit: () => void) {
    cancel(id);

    const timer = setTimeout(() => {
      pending.delete(id);
      commit();
    }, delayMs);

    pending.set(id, { timer, commit });
  }

  function flush() {
    for (const [id, entry] of pending) {
      cancel(id);
      entry.commit();
    }
  }

  return { schedule, cancel, flush };
}
