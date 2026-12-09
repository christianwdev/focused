import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Pause,
  Play,
  Plus,
  Repeat,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { TaskItem } from '../../shared/types';
import { formatDurationCompact } from '../utils/format';
import { TagPopover } from './TagPopover';

export interface SubStep {
  text: string;
  done: boolean;
}

export function parseTaskNotes(raw: string): { body: string; steps: SubStep[] } {
  if (!raw) return { body: '', steps: [] };
  const lines = raw.split(/\r?\n/);
  const bodyLines: string[] = [];
  const steps: SubStep[] = [];

  for (const line of lines) {
    const m = line.match(/^\s*(?:-\s*)?\[([ xX])\]\s+(.*)$/);
    if (m) {
      steps.push({ done: m[1].toLowerCase() === 'x', text: m[2] });
    } else {
      bodyLines.push(line);
    }
  }

  return {
    body: bodyLines.join('\n').trimEnd(),
    steps,
  };
}

export function serializeTaskNotes(body: string, steps: SubStep[]): string {
  const parts: string[] = [];
  const trimmedBody = body.trimEnd();
  if (trimmedBody) parts.push(trimmedBody);
  for (const s of steps) {
    if (s.text.trim()) {
      parts.push(`[${s.done ? 'x' : ' '}] ${s.text.trim()}`);
    }
  }
  return parts.join('\n');
}

interface TaskEditorCardProps {
  task: TaskItem;
  allTags: string[];
  getTagColor: (tag: string) => string;
  isRunningThis: boolean;
  onUpdate: (
    patch: Partial<Pick<TaskItem, 'title' | 'tag' | 'notes' | 'completed' | 'pinned' | 'daily'>>,
  ) => Promise<void>;
  onDelete: () => Promise<void>;
  onReorder: (dir: 'up' | 'down') => Promise<void>;
  onFocus: () => Promise<void>;
  onPause: () => Promise<void>;
  onClose: () => void;
}

export const TaskEditorCard: React.FC<TaskEditorCardProps> = ({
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
}) => {
  const parsedInitial = useMemo(() => parseTaskNotes(task.notes), [task.id]);

  const [title, setTitle] = useState(task.title);
  const [body, setBody] = useState(parsedInitial.body);
  const [steps, setSteps] = useState<SubStep[]>(parsedInitial.steps);
  const [newStepText, setNewStepText] = useState('');
  const [savedLabel, setSavedLabel] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Floating tag dropdown anchor
  const [tagAnchor, setTagAnchor] = useState<DOMRect | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  // Auto-grow notes textarea smoothly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(52, Math.min(220, el.scrollHeight))}px`;
  }, [body]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const persistNotes = (nextBody: string, nextSteps: SubStep[], immediate = false) => {
    const serialized = serializeTaskNotes(nextBody, nextSteps);
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const doSave = () => {
      void (async () => {
        await onUpdate({ notes: serialized });
        setSavedLabel('saved');
      })();
    };

    if (immediate) {
      setSavedLabel('saving');
      doSave();
    } else {
      setSavedLabel('saving');
      saveTimerRef.current = window.setTimeout(doSave, 360);
    }
  };

  const commitTitle = () => {
    const trimmed = title.trim();
    if (trimmed && trimmed !== task.title) {
      setSavedLabel('saving');
      void (async () => {
        await onUpdate({ title: trimmed });
        setSavedLabel('saved');
      })();
    } else if (!trimmed) {
      setTitle(task.title);
    }
  };

  const handleAddStep = (e: React.FormEvent) => {
    e.preventDefault();
    const t = newStepText.trim();
    if (!t) return;
    const nextSteps = [...steps, { text: t, done: false }];
    setSteps(nextSteps);
    setNewStepText('');
    persistNotes(body, nextSteps, true);
  };

  const toggleStep = (index: number) => {
    const nextSteps = steps.map((s, i) => (i === index ? { ...s, done: !s.done } : s));
    setSteps(nextSteps);
    persistNotes(body, nextSteps, true);
  };

  const removeStep = (index: number) => {
    const nextSteps = steps.filter((_, i) => i !== index);
    setSteps(nextSteps);
    persistNotes(body, nextSteps, true);
  };

  const doneSteps = steps.filter(s => s.done).length;

  return (
    <div className="task-editor-card">
      {/* Top: Check circle + clean borderless editable title */}
      <div className="editor-title-row">
        <button
          className={`check-ring ${task.completed ? 'checked' : ''}`}
          onClick={() => void onUpdate({ completed: !task.completed })}
          title={task.completed ? 'Mark incomplete' : 'Complete task'}
          style={{ marginTop: 3 }}
        >
          {task.completed && <Check size={10} strokeWidth={3} />}
        </button>

        <input
          className="editor-title-input"
          value={title}
          onChange={e => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitTitle();
              textareaRef.current?.focus();
            } else if (e.key === 'Escape') {
              commitTitle();
              onClose();
            }
          }}
          placeholder="Task title..."
        />
      </div>

      {/* Inline Properties Bar: Tag · Priority · Focus/Time */}
      <div className="editor-props-row">
        <button
          type="button"
          className={`editor-prop-chip ${task.tag ? 'has-val' : ''}`}
          onClick={e => {
            if (tagAnchor) {
              setTagAnchor(null);
            } else {
              setTagAnchor(e.currentTarget.getBoundingClientRect());
            }
          }}
        >
          {task.tag ? (
            <>
              <span className="p-dot" style={{ background: getTagColor(task.tag) }} />
              {task.tag}
            </>
          ) : (
            <>
              <Tag size={10} />
              Add tag
            </>
          )}
        </button>

        <button
          type="button"
          className={`editor-prop-chip ${task.pinned ? 'amber' : ''}`}
          onClick={() => void onUpdate({ pinned: !task.pinned })}
        >
          <Star size={10} fill={task.pinned ? 'currentColor' : 'none'} />
          {task.pinned ? 'Priority' : 'Star'}
        </button>

        <button
          type="button"
          className={`editor-prop-chip ${task.daily ? 'sky' : ''}`}
          onClick={() => void onUpdate({ daily: !task.daily })}
          title="Auto-resets unchecked every morning at midnight"
        >
          <Repeat size={10} />
          Daily
        </button>

        {!task.completed && (
          <button
            type="button"
            className={`editor-prop-chip ${isRunningThis ? 'mint' : ''}`}
            onClick={() => void (isRunningThis ? onPause() : onFocus())}
          >
            {isRunningThis ? <Pause size={10} /> : <Play size={10} />}
            {isRunningThis ? 'Focusing' : 'Focus'}
          </button>
        )}

        {task.totalSeconds > 0 && (
          <span className="editor-time-meta tabular">
            <Clock size={10} />
            {formatDurationCompact(task.totalSeconds)}
          </span>
        )}
      </div>

      {/* Floating Tag Dropdown (zero layout shift) */}
      {tagAnchor && (
        <TagPopover
          anchorRect={tagAnchor}
          currentTag={task.tag}
          allTags={allTags}
          getTagColor={getTagColor}
          onSelect={tag => {
            void onUpdate({ tag });
            setTagAnchor(null);
          }}
          onClose={() => setTagAnchor(null)}
        />
      )}

      {/* Clean Auto-Growing Borderless Notes Pad */}
      <textarea
        ref={textareaRef}
        className="editor-notes-pad"
        placeholder="Notes, links, or quick brain dump..."
        value={body}
        onChange={e => {
          setBody(e.target.value);
          persistNotes(e.target.value, steps, false);
        }}
        onBlur={() => persistNotes(body, steps, true)}
      />

      {/* Interactive Sub-steps Checklist */}
      <div className="editor-steps-section">
        {steps.length > 0 && (
          <div className="editor-steps-header">
            <span>Steps</span>
            <span className="tabular">
              {doneSteps}/{steps.length}
            </span>
          </div>
        )}

        {steps.map((step, idx) => (
          <div key={idx} className={`substep-row ${step.done ? 'done' : ''}`}>
            <button
              type="button"
              className={`substep-check ${step.done ? 'checked' : ''}`}
              onClick={() => toggleStep(idx)}
            >
              {step.done && <Check size={8} strokeWidth={3.2} />}
            </button>
            <span className="substep-text" onClick={() => toggleStep(idx)}>
              {step.text}
            </span>
            <button
              type="button"
              className="substep-del"
              onClick={() => removeStep(idx)}
              title="Remove step"
            >
              <X size={11} />
            </button>
          </div>
        ))}

        <form className="substep-add-form" onSubmit={handleAddStep}>
          <Plus size={12} color="#555b68" />
          <input
            className="substep-add-input"
            placeholder="Add a sub-step..."
            value={newStepText}
            onChange={e => setNewStepText(e.target.value)}
          />
        </form>
      </div>

      {/* Clean Action Footer */}
      <div className="editor-footer">
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button
            type="button"
            className="icon-btn mini-win-btn"
            onClick={() => void onReorder('up')}
            title="Move task up"
          >
            <ArrowUp size={12} />
          </button>
          <button
            type="button"
            className="icon-btn mini-win-btn"
            onClick={() => void onReorder('down')}
            title="Move task down"
          >
            <ArrowDown size={12} />
          </button>
          {savedLabel === 'saved' && <span className="editor-saved-hint">Saved</span>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {confirmDelete ? (
            <button type="button" className="btn btn-sm btn-danger" onClick={() => void onDelete()}>
              Confirm delete
            </button>
          ) : (
            <button
              type="button"
              className="icon-btn danger mini-win-btn"
              onClick={() => setConfirmDelete(true)}
              title="Delete task"
            >
              <Trash2 size={12} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              commitTitle();
              persistNotes(body, steps, true);
              onClose();
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
