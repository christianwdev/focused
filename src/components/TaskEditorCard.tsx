import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Trash2 } from 'lucide-react';
import type { TaskItem, TaskPatch } from '../../shared/types';
import { parseTaskNotes, serializeTaskNotes, type SubStep } from '../utils/taskNotes';
import { EditorPropsBar } from './checklist/EditorPropsBar';
import { EditorStepsSection } from './checklist/EditorStepsSection';
import { TagPopover } from './TagPopover';

const NOTES_DEBOUNCE_MS = 360;

interface EditorFooterProps {
  savedLabel: 'idle' | 'saving' | 'saved';
  confirmDelete: boolean;
  onReorder: (dir: 'up' | 'down') => Promise<void>;
  onRequestDelete: () => void;
  onConfirmDelete: () => Promise<void>;
  onDone: () => void;
}

function EditorFooter({
  savedLabel,
  confirmDelete,
  onReorder,
  onRequestDelete,
  onConfirmDelete,
  onDone,
}: EditorFooterProps) {
  return (
    <div className="editor-footer">
      <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
        <button
          type="button"
          className="icon-btn mini-win-btn"
          onClick={() => onReorder('up')}
          title="Move task up"
        >
          <ArrowUp size={12} />
        </button>

        <button
          type="button"
          className="icon-btn mini-win-btn"
          onClick={() => onReorder('down')}
          title="Move task down"
        >
          <ArrowDown size={12} />
        </button>

        {savedLabel === 'saved' && <span className="editor-saved-hint">Saved</span>}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {confirmDelete ? (
          <button type="button" className="btn btn-sm btn-danger" onClick={onConfirmDelete}>
            Confirm delete
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn danger mini-win-btn"
            onClick={onRequestDelete}
            title="Delete task"
          >
            <Trash2 size={12} />
          </button>
        )}

        <button type="button" className="btn btn-sm btn-primary" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

interface EditorTitleRowProps {
  completed: boolean;
  title: string;
  onToggleComplete: () => Promise<void>;
  onChangeTitle: (value: string) => void;
  onBlur: () => void;
  onEnter: () => void;
  onEscape: () => void;
}

function EditorTitleRow({
  completed,
  title,
  onToggleComplete,
  onChangeTitle,
  onBlur,
  onEnter,
  onEscape,
}: EditorTitleRowProps) {
  return (
    <div className="editor-title-row">
      <button
        type="button"
        className={`check-ring ${completed ? 'checked' : ''}`}
        onClick={onToggleComplete}
        title={completed ? 'Mark incomplete' : 'Complete task'}
        style={{ marginTop: 3 }}
      >
        {completed && <Check size={10} strokeWidth={3} />}
      </button>

      <input
        className="editor-title-input"
        aria-label="Task title"
        value={title}
        onChange={e => onChangeTitle(e.target.value)}
        onBlur={onBlur}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onEnter();
          } else if (e.key === 'Escape') {
            onEscape();
          }
        }}
        placeholder="Task title..."
      />
    </div>
  );
}

function useTaskEditorState(task: TaskItem, onUpdate: (patch: TaskPatch) => Promise<void>) {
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
        .then(() => setSavedLabel('saved'))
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
        .then(() => setSavedLabel('saved'))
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

interface TaskEditorCardProps {
  task: TaskItem;
  allTags: string[];
  getTagColor: (tag: string) => string;
  isRunningThis: boolean;
  onUpdate: (patch: TaskPatch) => Promise<void>;
  onDelete: () => Promise<void>;
  onReorder: (dir: 'up' | 'down') => Promise<void>;
  onFocus: () => Promise<void>;
  onPause: () => Promise<void>;
  onClose: () => void;
}

export function TaskEditorCard({
  task,
  allTags,
  getTagColor,
  isRunningThis,
  onUpdate,
  onDelete,
  onReorder,
  onFocus,
  onPause,
  onClose,
}: TaskEditorCardProps) {
  const editor = useTaskEditorState(task, onUpdate);
  const [newStepText, setNewStepText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tagAnchor, setTagAnchor] = useState<DOMRect | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;

    if (!el) return;

    el.style.height = 'auto';
    el.style.height = `${String(Math.max(52, Math.min(220, el.scrollHeight)))}px`;
  }, [editor.body]);

  return (
    <div className="task-editor-card">
      <EditorTitleRow
        completed={task.completed}
        title={editor.title}
        onToggleComplete={() => onUpdate({ completed: !task.completed })}
        onChangeTitle={editor.setTitle}
        onBlur={editor.commitTitle}
        onEnter={() => {
          editor.commitTitle();
          textareaRef.current?.focus();
        }}
        onEscape={() => {
          editor.commitTitle();
          onClose();
        }}
      />

      <EditorPropsBar
        task={task}
        getTagColor={getTagColor}
        isRunningThis={isRunningThis}
        onToggleTagPicker={rect => setTagAnchor(cur => (cur ? null : rect))}
        onUpdate={onUpdate}
        onFocus={onFocus}
        onPause={onPause}
      />

      {tagAnchor && (
        <TagPopover
          anchorRect={tagAnchor}
          currentTag={task.tag}
          allTags={allTags}
          getTagColor={getTagColor}
          onSelect={tag => {
            onUpdate({ tag }).catch(console.error);
            setTagAnchor(null);
          }}
          onClose={() => setTagAnchor(null)}
        />
      )}

      <textarea
        ref={textareaRef}
        className="editor-notes-pad"
        aria-label="Task notes"
        placeholder="Notes, links, or quick brain dump..."
        value={editor.body}
        onChange={e => {
          editor.setBody(e.target.value);
          editor.persistNotes(e.target.value, editor.steps, false);
        }}
        onBlur={() => editor.persistNotes(editor.body, editor.steps, true)}
      />

      <EditorStepsSection
        steps={editor.steps}
        newStepText={newStepText}
        onNewStepChange={setNewStepText}
        onAddStep={e => {
          e.preventDefault();
          const trimmed = newStepText.trim();

          if (!trimmed) return;

          const next = [...editor.steps, { text: trimmed, done: false }];
          editor.setSteps(next);
          setNewStepText('');
          editor.persistNotes(editor.body, next, true);
        }}
        onToggleStep={idx => {
          const next = editor.steps.map((s, i) => (i === idx ? { ...s, done: !s.done } : s));
          editor.setSteps(next);
          editor.persistNotes(editor.body, next, true);
        }}
        onRemoveStep={idx => {
          const next = editor.steps.filter((_, i) => i !== idx);
          editor.setSteps(next);
          editor.persistNotes(editor.body, next, true);
        }}
      />

      <EditorFooter
        savedLabel={editor.savedLabel}
        confirmDelete={confirmDelete}
        onReorder={onReorder}
        onRequestDelete={() => setConfirmDelete(true)}
        onConfirmDelete={onDelete}
        onDone={() => {
          editor.commitTitle();
          editor.persistNotes(editor.body, editor.steps, true);
          onClose();
        }}
      />
    </div>
  );
}
