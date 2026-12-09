import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  GripVertical,
  ListChecks,
  Pause,
  Play,
  Plus,
  Repeat,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { AppState, TaskItem, TaskPatch } from '../../shared/types';
import { usePointerDrag } from '../hooks/usePointerDrag';
import { formatDurationCompact } from '../utils/format';
import { extractInlineHashTag, getTagColor, parseTrailingHash } from '../utils/tags';
import { parseTaskNotes, serializeTaskNotes } from '../utils/taskNotes';
import { TaskEditorCard } from './TaskEditorCard';
import { TagPopover } from './TagPopover';

interface ChecklistViewProps {
  state: AppState;
  onAddTask: (title: string, tag: string) => Promise<void>;
  onUpdateTask: (id: string, patch: TaskPatch) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onReorderTask: (id: string, direction: 'up' | 'down') => Promise<void>;
  onReorderList: (orderedIds: string[]) => Promise<void>;
  onFocusTask: (taskId: string) => Promise<void>;
  onPauseTimer: () => Promise<void>;
}

type SparkStyle = React.CSSProperties & { '--a': string };

export const ChecklistView: React.FC<ChecklistViewProps> = ({
  state,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
  onReorderTask,
  onReorderList,
  onFocusTask,
  onPauseTimer,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [pendingTag, setPendingTag] = useState<string>('');
  const [acIndex, setAcIndex] = useState(0);

  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [showCompleted, setShowCompleted] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [collapsedSubsteps, setCollapsedSubsteps] = useState<Record<string, boolean>>({});
  const [tagDropdown, setTagDropdown] = useState<{ taskId: string; rect: DOMRect } | null>(null);

  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>({});
  const [completedPulseKey, setCompletedPulseKey] = useState(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const deleteTimerRef = useRef<number | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const timersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    return () => {
      Object.values(timersRef.current).forEach(t => window.clearTimeout(t));
      if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
    };
  }, []);

  const armDeleteConfirm = (taskId: string) => {
    if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
    setConfirmDeleteId(taskId);
    deleteTimerRef.current = window.setTimeout(() => {
      deleteTimerRef.current = null;
      setConfirmDeleteId(cur => (cur === taskId ? null : cur));
    }, 3200);
  };

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const t of state.tasks) {
      if (t.tag) set.add(t.tag);
    }
    return Array.from(set).toSorted((a, b) => a.localeCompare(b));
  }, [state.tasks]);

  const hashMatch = useMemo(() => parseTrailingHash(newTitle), [newTitle]);
  const acOptions = useMemo(() => {
    if (!hashMatch) return [];
    const q = hashMatch.query;
    const matches = allTags.filter(t => t.toLowerCase().includes(q));
    const exact = matches.some(t => t.toLowerCase() === q);
    const items: Array<{ label: string; isNew: boolean }> = matches.map(t => ({
      label: t,
      isNew: false,
    }));
    if (q.length > 0 && !exact) {
      items.push({ label: q, isNew: true });
    }
    return items.slice(0, 6);
  }, [hashMatch, allTags]);

  useEffect(() => {
    setAcIndex(0);
  }, [hashMatch?.query]);

  const { activeTasks, doneTasks } = useMemo(() => {
    const filtered = state.tasks.filter(t => selectedTag === 'all' || t.tag === selectedTag);
    const active = filtered
      .filter(t => !t.completed)
      .toSorted((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return a.order - b.order;
      });
    const done = filtered
      .filter(t => t.completed)
      .toSorted((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
    return { activeTasks: active, doneTasks: done };
  }, [state.tasks, selectedTag]);

  const {
    drag,
    displayedActiveTasks,
    rowRefs,
    suppressClickUntilRef,
    startPointerDrag,
    cancelDrag,
  } = usePointerDrag({
    activeTasks,
    completingIds,
    editingTaskId,
    onUpdateTask,
    onReorderList,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setEditingTaskId(null);
        inputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setEditingTaskId(null);
        setTagDropdown(null);
        setConfirmDeleteId(null);
        cancelDrag();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancelDrag]);

  const effectivePendingTag = pendingTag || (selectedTag !== 'all' ? selectedTag : '');

  const applyAutocompleteTag = (tagLabel: string) => {
    if (!hashMatch) return;
    const before = newTitle.slice(0, hashMatch.startIndex).trimEnd();
    setNewTitle(before ? `${before} ` : '');
    setPendingTag(tagLabel);
    inputRef.current?.focus();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (acOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcIndex(i => (i + 1) % acOptions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcIndex(i => (i - 1 + acOptions.length) % acOptions.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        const picked = acOptions[acIndex] ?? acOptions[0];
        if (picked) applyAutocompleteTag(picked.label);
        return;
      }
    }

    if (e.key === 'Backspace' && newTitle === '' && pendingTag) {
      setPendingTag('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { cleanTitle, extractedTag } = extractInlineHashTag(newTitle);
    if (!cleanTitle) return;
    const finalTag = extractedTag ?? effectivePendingTag;
    await onAddTask(cleanTitle, finalTag);
    setNewTitle('');
    setPendingTag('');
  };

  const handleToggleComplete = (task: TaskItem) => {
    if (task.completed) {
      void onUpdateTask(task.id, { completed: false });
      return;
    }
    if (completingIds[task.id]) return;

    if (editingTaskId === task.id) setEditingTaskId(null);
    setCompletingIds(prev => ({ ...prev, [task.id]: true }));
    const timer = window.setTimeout(() => {
      delete timersRef.current[task.id];
      void onUpdateTask(task.id, { completed: true }).finally(() => {
        setCompletingIds(prev => {
          const next = { ...prev };
          delete next[task.id];
          return next;
        });
        setCompletedPulseKey(k => k + 1);
      });
    }, 520);
    timersRef.current[task.id] = timer;
  };

  const openTagPicker = (task: TaskItem, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (tagDropdown?.taskId === task.id) {
      setTagDropdown(null);
    } else {
      setTagDropdown({ taskId: task.id, rect: e.currentTarget.getBoundingClientRect() });
    }
  };

  const assignTagToTask = async (taskId: string, tag: string) => {
    await onUpdateTask(taskId, { tag });
    setTagDropdown(null);
  };

  const handleToggleInlineSubStep = async (task: TaskItem, stepIndex: number) => {
    const parsed = parseTaskNotes(task.notes);
    const nextSteps = parsed.steps.map((s, idx) =>
      idx === stepIndex ? { ...s, done: !s.done } : s,
    );
    await onUpdateTask(task.id, { notes: serializeTaskNotes(parsed.body, nextSteps) });
  };

  const renderTaskRow = (task: TaskItem, index: number) => {
    const isCompleting = completingIds[task.id] ?? false;
    const isActiveTask = state.timer.activeTaskId === task.id && !task.completed && !isCompleting;
    const isRunningThis = isActiveTask && state.timer.running;
    const isEditing = editingTaskId === task.id && !isCompleting;
    const isPickingTag = tagDropdown?.taskId === task.id;
    const isPlaceholder = Boolean(drag?.active && drag.task.id === task.id);

    if (isEditing) {
      return (
        <TaskEditorCard
          key={task.id}
          task={task}
          allTags={allTags}
          getTagColor={getTagColor}
          isRunningThis={isRunningThis}
          onUpdate={patch => onUpdateTask(task.id, patch)}
          onDelete={async () => {
            setEditingTaskId(null);
            await onDeleteTask(task.id);
          }}
          onReorder={dir => onReorderTask(task.id, dir)}
          onFocus={() => onFocusTask(task.id)}
          onPause={onPauseTimer}
          onClose={() => setEditingTaskId(null)}
        />
      );
    }

    if (isPlaceholder && drag) {
      return (
        <div
          key={task.id}
          className="drag-slot-placeholder"
          style={{ height: Math.max(44, drag.height) }}
        />
      );
    }

    const parsedNotes = parseTaskNotes(task.notes);
    const firstNoteLine = parsedNotes.body.split(/\r?\n/).find(l => l.trim()) ?? '';
    const doneStepsCount = parsedNotes.steps.filter(s => s.done).length;
    const totalStepsCount = parsedNotes.steps.length;

    return (
      <div
        key={task.id}
        ref={el => {
          rowRefs.current[task.id] = el;
        }}
        onPointerDown={e => startPointerDrag(e, task, index)}
        className={`task-row-item ${isActiveTask ? 'active-focus' : ''} ${
          task.completed ? 'done' : ''
        } ${isCompleting ? 'completing' : ''} ${isPickingTag ? 'expanded' : ''}`}
      >
        <div className="task-main">
          {!task.completed && (
            <span className="drag-grip" title="Drag to reorder">
              <GripVertical size={12} />
            </span>
          )}

          <div className="check-wrap">
            <button
              className={`check-ring ${isCompleting ? 'completing' : task.completed ? 'checked' : ''}`}
              onClick={() => handleToggleComplete(task)}
              title={task.completed ? 'Mark incomplete' : 'Complete'}
            >
              {(task.completed || isCompleting) && <Check size={10} strokeWidth={3} />}
            </button>
            {isCompleting && (
              <>
                <span className="check-ripple" />
                {[0, 60, 120, 180, 240, 300].map(deg => {
                  const sparkStyle: SparkStyle = { '--a': `${String(deg)}deg` };
                  return <span key={deg} className="check-spark" style={sparkStyle} />;
                })}
              </>
            )}
          </div>

          <div className="task-text-col">
            <div
              className="task-name"
              onClick={() => {
                if (Date.now() < suppressClickUntilRef.current) return;
                setTagDropdown(null);
                setEditingTaskId(task.id);
              }}
              title="Click to edit notes, sub-steps & details"
            >
              <span className="task-name-wrap">{task.title}</span>
            </div>

            {firstNoteLine && !task.completed && (
              <div
                className="task-note-preview"
                onClick={() => {
                  if (Date.now() < suppressClickUntilRef.current) return;
                  setEditingTaskId(task.id);
                }}
              >
                {firstNoteLine}
              </div>
            )}

            <div className="task-meta">
              {task.pinned && !task.completed && (
                <span className="star-mark" title="Top priority">
                  <Star size={10} fill="currentColor" />
                </span>
              )}

              {task.daily && (
                <span className="daily-pill" title="Repeats daily at midnight">
                  <Repeat size={9} />
                  daily
                </span>
              )}

              {task.tag ? (
                <button
                  type="button"
                  className="project-tag-btn"
                  onClick={e => openTagPicker(task, e)}
                  title="Change or remove project tag"
                >
                  <span className="p-dot" style={{ background: getTagColor(task.tag) }} />
                  {task.tag}
                </button>
              ) : (
                !task.completed && (
                  <button
                    type="button"
                    className="add-tag-ghost"
                    onClick={e => openTagPicker(task, e)}
                    title="Assign project tag"
                  >
                    + tag
                  </button>
                )
              )}

              {totalStepsCount > 0 && (
                <button
                  type="button"
                  className={`steps-progress-pill ${doneStepsCount === totalStepsCount ? 'all-done' : ''}`}
                  onClick={e => {
                    e.stopPropagation();
                    setCollapsedSubsteps(prev => ({
                      ...prev,
                      [task.id]: !prev[task.id],
                    }));
                  }}
                  title={collapsedSubsteps[task.id] ? 'Show sub-steps' : 'Hide sub-steps'}
                >
                  <ListChecks size={10} />
                  <span className="tabular">
                    {doneStepsCount}/{totalStepsCount}
                  </span>
                  {collapsedSubsteps[task.id] ? (
                    <ChevronRight size={10} />
                  ) : (
                    <ChevronDown size={10} />
                  )}
                </button>
              )}

              {task.totalSeconds > 0 && (
                <span className="task-duration tabular">
                  <Clock size={10} />
                  {formatDurationCompact(task.totalSeconds)}
                </span>
              )}
            </div>
          </div>

          {/* Clear 1-click Focus / Start / Pause pill + Star + Delete */}
          {!task.completed ? (
            <div
              className={`task-focus-actions ${
                isRunningThis || confirmDeleteId === task.id ? 'always-visible' : ''
              }`}
            >
              {confirmDeleteId === task.id ? (
                <button
                  type="button"
                  className="row-delete-confirm"
                  onClick={e => {
                    e.stopPropagation();
                    if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
                    setConfirmDeleteId(null);
                    void onDeleteTask(task.id);
                  }}
                  title="Click again to permanently delete"
                >
                  <Trash2 size={10} />
                  <span>Delete?</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={`row-focus-pill ${isRunningThis ? 'running' : isActiveTask ? 'selected' : ''}`}
                    onClick={e => {
                      e.stopPropagation();
                      void (isRunningThis ? onPauseTimer() : onFocusTask(task.id));
                    }}
                    title={
                      isRunningThis
                        ? 'Pause focus timer'
                        : isActiveTask
                          ? 'Start timer on this task'
                          : 'Switch focus to this task'
                    }
                  >
                    {isRunningThis ? (
                      <>
                        <Pause size={10} />
                        <span>Pause</span>
                      </>
                    ) : isActiveTask ? (
                      <>
                        <Play size={10} style={{ marginLeft: 1 }} />
                        <span>{state.timer.elapsedSeconds > 0 ? 'Resume' : 'Start'}</span>
                      </>
                    ) : (
                      <>
                        <Play size={10} style={{ marginLeft: 1 }} />
                        <span>Focus</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    className={`icon-btn star-hover-btn ${task.pinned ? 'active' : ''}`}
                    style={task.pinned ? { color: '#f5a524' } : undefined}
                    onClick={e => {
                      e.stopPropagation();
                      void onUpdateTask(task.id, { pinned: !task.pinned });
                    }}
                    title={task.pinned ? 'Unpin priority' : 'Star as priority'}
                  >
                    <Star size={12} fill={task.pinned ? 'currentColor' : 'none'} />
                  </button>

                  <button
                    type="button"
                    className="icon-btn danger row-del-hover-btn"
                    onClick={e => {
                      e.stopPropagation();
                      armDeleteConfirm(task.id);
                    }}
                    title="Delete task"
                  >
                    <Trash2 size={12} />
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="task-focus-actions">
              <button
                type="button"
                className="icon-btn danger"
                onClick={e => {
                  e.stopPropagation();
                  void onDeleteTask(task.id);
                }}
                title="Delete completed task"
              >
                <Trash2 size={12} />
              </button>
            </div>
          )}
        </div>

        {/* Inline Sub-steps Tree */}
        {totalStepsCount > 0 && !task.completed && !collapsedSubsteps[task.id] && (
          <div className="inline-substeps-tree">
            {parsedNotes.steps.map((step, idx) => (
              <div
                key={idx}
                className={`inline-substep-item ${step.done ? 'done' : ''}`}
                onClick={() => void handleToggleInlineSubStep(task, idx)}
              >
                <button
                  type="button"
                  className={`substep-check ${step.done ? 'checked' : ''}`}
                  onClick={e => {
                    e.stopPropagation();
                    void handleToggleInlineSubStep(task, idx);
                  }}
                >
                  {step.done && <Check size={8} strokeWidth={3.2} />}
                </button>
                <span className="inline-substep-text">{step.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="command-add-wrap">
        <form className="command-add" onSubmit={e => void handleSubmit(e)}>
          <div className="command-add-row">
            <Plus size={14} color="#555b68" />
            <input
              ref={inputRef}
              className="command-input"
              placeholder="Add task... type # to tag"
              value={newTitle}
              onChange={e => setNewTitle(e.target.value)}
              onKeyDown={handleInputKeyDown}
            />
            {effectivePendingTag && (
              <span className="pending-tag-pill">
                <span className="p-dot" style={{ background: getTagColor(effectivePendingTag) }} />
                {effectivePendingTag}
                {pendingTag && (
                  <button
                    type="button"
                    className="pending-tag-x"
                    onClick={() => setPendingTag('')}
                    title="Clear tag"
                  >
                    <X size={10} />
                  </button>
                )}
              </span>
            )}
            <button
              type="submit"
              className="command-submit"
              disabled={!newTitle.trim()}
              title="Add (Enter)"
            >
              <Plus size={13} strokeWidth={2.5} />
            </button>
          </div>
        </form>

        {acOptions.length > 0 && (
          <div className="ac-popover">
            <div className="ac-hint">
              <span>Projects</span>
              <span>Tab / Enter</span>
            </div>
            {acOptions.map((opt, idx) => (
              <button
                key={`${opt.label}-${opt.isNew}`}
                type="button"
                className={`picker-option ${idx === acIndex ? 'selected' : ''}`}
                onMouseDown={e => {
                  e.preventDefault();
                  applyAutocompleteTag(opt.label);
                }}
              >
                <span className="p-dot" style={{ background: getTagColor(opt.label) }} />
                <span>{opt.isNew ? `Create #${opt.label}` : `#${opt.label}`}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {allTags.length > 0 && (
        <div className="project-filter-strip">
          <button
            className={`chip ${selectedTag === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedTag('all')}
          >
            All
          </button>
          {allTags.map(tag => (
            <button
              key={tag}
              className={`chip ${selectedTag === tag ? 'active' : ''}`}
              onClick={() => setSelectedTag(selectedTag === tag ? 'all' : tag)}
            >
              <span className="p-dot" style={{ background: getTagColor(tag) }} />
              {tag}
            </button>
          ))}
        </div>
      )}

      <div className={`surface-group ${drag?.active ? 'is-dragging-list' : ''}`}>
        {displayedActiveTasks.length === 0 ? (
          <div className="empty-state">All clear. Type above to add what's next.</div>
        ) : (
          displayedActiveTasks.map((t, idx) => renderTaskRow(t, idx))
        )}
      </div>

      {doneTasks.length > 0 && (
        <div>
          <button
            key={completedPulseKey}
            className={`completed-accordion-btn ${completedPulseKey > 0 ? 'completed-bump' : ''}`}
            onClick={() => setShowCompleted(!showCompleted)}
          >
            {showCompleted ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            Completed ({doneTasks.length})
          </button>
          {showCompleted && (
            <div className="surface-group" style={{ marginTop: 6 }}>
              {doneTasks.map((t, idx) => renderTaskRow(t, idx))}
            </div>
          )}
        </div>
      )}

      {/* Physical Floating Dragged Card Overlay */}
      {drag && drag.active && (
        <div
          className="floating-drag-card"
          style={{
            left: drag.x,
            top: drag.y,
            width: drag.width,
            transform: `scale(1.03) rotate(${drag.tilt.toFixed(2)}deg)`,
          }}
        >
          <span className="drag-grip" style={{ opacity: 1, marginLeft: 0 }}>
            <GripVertical size={12} />
          </span>
          <span className="check-ring" style={{ marginTop: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              className="task-name"
              style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            >
              {drag.task.title}
            </div>
            {drag.task.tag && (
              <div className="project-dot-label" style={{ fontSize: 10.5, marginTop: 2 }}>
                <span className="p-dot" style={{ background: getTagColor(drag.task.tag) }} />
                {drag.task.tag}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Tag Dropdown */}
      {tagDropdown &&
        (() => {
          const targetTask = state.tasks.find(t => t.id === tagDropdown.taskId);
          if (!targetTask) return null;
          return (
            <TagPopover
              anchorRect={tagDropdown.rect}
              currentTag={targetTask.tag}
              allTags={allTags}
              getTagColor={getTagColor}
              onSelect={tag => void assignTagToTask(targetTask.id, tag)}
              onClose={() => setTagDropdown(null)}
            />
          );
        })()}
    </>
  );
};
