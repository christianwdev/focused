import { useEffect, useRef, useState } from 'react';
import type { TaskItem, TaskPatch } from '../../shared/types';
import { parseTaskNotes, serializeTaskNotes, type SubStep } from '../utils/taskNotes';

const NOTES_DEBOUNCE_MS = 360;

export function useTaskEditorState(task: TaskItem, onUpdate: (patch: TaskPatch) => Promise<void>) {
  const [title, setTitle] = useState(task.title);
  const [notesDraft, setNotesDraft] = useState(() => parseTaskNotes(task.notes));
  const [savedLabel, setSavedLabel] = useState<'idle' | 'saving' | 'saved'>('idle');
  const saveTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    },
    [],
  );

  const setBody = (body: string) => setNotesDraft(prev => ({ ...prev, body }));
  const setSteps = (steps: SubStep[]) => setNotesDraft(prev => ({ ...prev, steps }));

  const persistNotes = (nextBody: string, nextSteps: SubStep[], immediate = false) => {
    const serialized = serializeTaskNotes(nextBody, nextSteps);

    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const doSave = () => {
      onUpdate({ notes: serialized })
        .then(() => {
          setSavedLabel('saved');

          return undefined;
        })
        .catch(console.error);
    };

    setSavedLabel('saving');

    if (immediate) {
      doSave();
    } else {
      saveTimerRef.current = window.setTimeout(doSave, NOTES_DEBOUNCE_MS);
    }
  };

  const commitTitle = () => {
    const trimmed = title.trim();

    if (trimmed && trimmed !== task.title) {
      setSavedLabel('saving');

      onUpdate({ title: trimmed })
        .then(() => {
          setSavedLabel('saved');

          return undefined;
        })
        .catch(console.error);
    } else if (!trimmed) {
      setTitle(task.title);
    }
  };

  return {
    title,
    setTitle,
    body: notesDraft.body,
    setBody,
    steps: notesDraft.steps,
    setSteps,
    savedLabel,
    persistNotes,
    commitTitle,
  };
}
