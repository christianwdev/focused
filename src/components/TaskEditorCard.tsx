import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { useTaskEditorState } from '../hooks/useTaskEditorState';
import { getTagColor } from '../utils/tags';
import { NotePreview } from './checklist/NotePreview';
import { EditorFooter } from './checklist/EditorFooter';
import { EditorPropsBar } from './checklist/EditorPropsBar';
import { EditorStepsSection } from './checklist/EditorStepsSection';
import { getTagAnchor, TagPopover, type TagAnchor } from './TagPopover';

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
        className={`check-ring editor-check-ring ${completed ? 'checked' : ''}`}
        onClick={onToggleComplete}
        title={completed ? 'Mark incomplete' : 'Complete task'}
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

interface TaskEditorCardProps {
  task: TaskItem;
  allTags: string[];
  isRunningThis: boolean;
  onClose: () => void;
}

export function TaskEditorCard({ task, allTags, isRunningThis, onClose }: TaskEditorCardProps) {
  const { actions } = useFocused();
  const editor = useTaskEditorState(task, patch => actions.updateTask(task.id, patch));
  const [preview, setPreview] = useState(false);
  const [newStepText, setNewStepText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tagAnchor, setTagAnchor] = useState<TagAnchor | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;

    if (!el) return;

    el.style.height = 'auto';
    el.style.height = `${String(Math.max(52, Math.min(220, el.scrollHeight)))}px`;
  }, [editor.body, preview]);

  const handleDelete = async () => {
    onClose();
    await actions.deleteTask(task.id);
  };

  return (
    <div className="task-editor-card">
      <EditorTitleRow
        completed={task.completed}
        title={editor.title}
        onToggleComplete={() => actions.updateTask(task.id, { completed: !task.completed })}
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
        onToggleTagPicker={trigger => setTagAnchor(tagAnchor ? null : getTagAnchor(trigger))}
        onUpdate={patch => actions.updateTask(task.id, patch)}
        onFocus={() => actions.startTimer(task.id)}
        onPause={actions.pauseTimer}
      />

      {tagAnchor && (
        <TagPopover
          anchor={tagAnchor}
          currentTag={task.tag}
          allTags={allTags}
          getTagColor={getTagColor}
          onSelect={tag => {
            actions.updateTask(task.id, { tag }).catch(console.error);
            setTagAnchor(null);
          }}
          onClose={() => setTagAnchor(null)}
        />
      )}

      <div className="row-between note-toolbar">
        <span>Notes</span>
        <button
          type="button"
          className="btn btn-sm"
          aria-pressed={preview}
          onClick={() => setPreview(v => !v)}
        >
          {preview ? 'Edit Markdown' : 'Preview Markdown'}
        </button>
      </div>
      {preview ? (
        <NotePreview body={editor.body} />
      ) : (
        <textarea
          ref={textareaRef}
          className="editor-notes-pad"
          aria-label="Task notes"
          placeholder="Write Markdown…"
          value={editor.body}
          onChange={e => {
            editor.setBody(e.target.value);
            editor.persistNotes(e.target.value, editor.steps, false);
          }}
          onBlur={() => editor.persistNotes(editor.body, editor.steps, true)}
        />
      )}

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
        onRename={(idx, text) => {
          const next = editor.steps.map((s, i) => (i === idx ? { ...s, text } : s));
          editor.setSteps(next);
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
        onMoved={onClose}
        task={task}
        savedLabel={editor.savedLabel}
        confirmDelete={confirmDelete}
        onReorder={dir => actions.reorderTask(task.id, dir)}
        onRequestDelete={() => setConfirmDelete(true)}
        onConfirmDelete={handleDelete}
        onDone={() => {
          editor.commitTitle();
          editor.persistNotes(editor.body, editor.steps, true);
          onClose();
        }}
      />
    </div>
  );
}
