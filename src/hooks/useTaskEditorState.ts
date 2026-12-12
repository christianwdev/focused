import { useState } from 'react';
import type { TaskItem, TaskPatch } from '../../shared/types';
import { parseTaskNotes, serializeTaskNotes, type SubStep } from '../utils/taskNotes';
import { usePendingEdits } from './usePendingEdits';

const NOTES_DEBOUNCE_MS = 360;

export function useTaskEditorState(task: TaskItem, onUpdate: (patch: TaskPatch) => Promise<void>) {
  const [title, setTitle] = useState(task.title);
  const [notesDraft, setNotesDraft] = useState(() => parseTaskNotes(task.notes));
  const [savedLabel, setSavedLabel] = useState<'idle' | 'saving' | 'saved'>('idle');
  const edits = usePendingEdits();

  const setBody = (body: string) => setNotesDraft(prev => ({ ...prev, body }));
  const setSteps = (steps: SubStep[]) => setNotesDraft(prev => ({ ...prev, steps }));

  const persistNotes = (nextBody: string, nextSteps: SubStep[], immediate = false) => {
    const serialized = serializeTaskNotes(nextBody, nextSteps);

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
      edits.cancel(task.id);
      doSave();
    } else {
      edits.schedule(task.id, NOTES_DEBOUNCE_MS, doSave);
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
