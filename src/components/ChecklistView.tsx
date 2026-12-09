import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { AppState, TaskItem, TaskPatch } from '../../shared/types';
import { usePointerDrag } from '../hooks/usePointerDrag';
import { getTagColor } from '../utils/tags';
import { FloatingDragOverlay } from './checklist/FloatingDragOverlay';
import { QuickAddTaskBar } from './checklist/QuickAddTaskBar';
import { TaskItemSlot } from './checklist/TaskItemSlot';
import { TagPopover } from './TagPopover';

function partitionTasks(tasks: TaskItem[], selectedTag: string) {
  const tagSet = new Set<string>();
  for (const t of tasks) if (t.tag) tagSet.add(t.tag);
  const allTags = Array.from(tagSet).toSorted((a, b) => a.localeCompare(b));
  const filtered = tasks.filter(t => selectedTag === 'all' || t.tag === selectedTag);
  return {
    allTags,
    activeTasks: filtered.filter(t => !t.completed).toSorted(compareActiveTasks),
    doneTasks: filtered
      .filter(t => t.completed)
      .toSorted((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')),
  };
}

function compareActiveTasks(a: TaskItem, b: TaskItem): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return a.order - b.order;
}

const TagFilterStrip: React.FC<{
  tags: string[];
  selectedTag: string;
  onSelect: (tag: string) => void;
}> = ({ tags, selectedTag, onSelect }) => {
  if (tags.length === 0) return null;

  return (
    <div className="project-filter-strip">
      <button
        type="button"
        className={`chip ${selectedTag === 'all' ? 'active' : ''}`}
        onClick={() => onSelect('all')}
      >
        All
      </button>
      {tags.map(tag => (
        <button
          key={tag}
          type="button"
          className={`chip ${selectedTag === tag ? 'active' : ''}`}
          onClick={() => onSelect(selectedTag === tag ? 'all' : tag)}
        >
          <span className="p-dot" style={{ background: getTagColor(tag) }} />
          {tag}
        </button>
      ))}
    </div>
  );
};

function useChecklistTimers(
  onUpdateTask: (id: string, patch: TaskPatch) => Promise<void>,
  onDeleteTask: (id: string) => Promise<void>,
  onCloseEditIfMatches: (id: string) => void,
) {
  const [completingIds, setCompletingIds] = useState<Record<string, boolean>>({});
  const [completedPulseKey, setCompletedPulseKey] = useState(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const deleteTimerRef = useRef<number | null>(null);
  const timersRef = useRef<Record<string, number>>({});

  useEffect(
    () => () => {
      Object.values(timersRef.current).forEach(t => window.clearTimeout(t));
      if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
    },
    [],
  );

  const toggleComplete = (task: TaskItem) => {
    if (task.completed) {
      void onUpdateTask(task.id, { completed: false });
      return;
    }
    if (completingIds[task.id]) return;
    onCloseEditIfMatches(task.id);
    setCompletingIds(prev => ({ ...prev, [task.id]: true }));
    timersRef.current[task.id] = window.setTimeout(() => {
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
  };

  const armDelete = (taskId: string) => {
    if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
    setConfirmDeleteId(taskId);
    deleteTimerRef.current = window.setTimeout(() => {
      deleteTimerRef.current = null;
      setConfirmDeleteId(cur => (cur === taskId ? null : cur));
    }, 3200);
  };

  const confirmDelete = async (taskId: string) => {
    if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current);
    setConfirmDeleteId(null);
    await onDeleteTask(taskId);
  };

  return {
    completingIds,
    completedPulseKey,
    confirmDeleteId,
    setConfirmDeleteId,
    toggleComplete,
    armDelete,
    confirmDelete,
  };
}

const CompletedTasksAccordion: React.FC<{
  count: number;
  open: boolean;
  pulseKey: number;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ count, open, pulseKey, onToggle, children }) => {
  if (count === 0) return null;
  return (
    <div>
      <button
        key={pulseKey}
        type="button"
        className={`completed-accordion-btn ${pulseKey > 0 ? 'completed-bump' : ''}`}
        onClick={onToggle}
      >
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        Completed ({count})
      </button>
      {open && (
        <div className="surface-group" style={{ marginTop: 6 }}>
          {children}
        </div>
      )}
    </div>
  );
};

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
  const [selectedTag, setSelectedTag] = useState('all');
  const [showCompleted, setShowCompleted] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [collapsedSubsteps, setCollapsedSubsteps] = useState<Record<string, boolean>>({});
  const [tagDropdown, setTagDropdown] = useState<{ taskId: string; rect: DOMRect } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const timers = useChecklistTimers(onUpdateTask, onDeleteTask, id => {
    setEditingTaskId(cur => (cur === id ? null : cur));
  });

  const { allTags, activeTasks, doneTasks } = useMemo(
    () => partitionTasks(state.tasks, selectedTag),
    [state.tasks, selectedTag],
  );

  const drag = usePointerDrag({
    activeTasks,
    completingIds: timers.completingIds,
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
        timers.setConfirmDeleteId(null);
        drag.cancelDrag();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drag.cancelDrag, timers.setConfirmDeleteId]);

  const renderSlot = (task: TaskItem, index: number) => (
    <TaskItemSlot
      key={task.id}
      task={task}
      state={state}
      allTags={allTags}
      editingTaskId={editingTaskId}
      completingIds={timers.completingIds}
      collapsedSubsteps={collapsedSubsteps}
      tagDropdownTaskId={tagDropdown?.taskId ?? null}
      confirmDeleteId={timers.confirmDeleteId}
      drag={drag.drag}
      setRowRef={el => {
        drag.rowRefs.current[task.id] = el;
      }}
      onPointerDown={e => drag.startPointerDrag(e, task, index)}
      onToggleComplete={() => timers.toggleComplete(task)}
      onEditClick={() => {
        if (Date.now() < drag.suppressClickUntilRef.current) return;
        setTagDropdown(null);
        setEditingTaskId(task.id);
      }}
      onCloseEdit={() => setEditingTaskId(null)}
      onOpenTagPicker={e => {
        e.stopPropagation();
        setTagDropdown(cur =>
          cur?.taskId === task.id
            ? null
            : { taskId: task.id, rect: e.currentTarget.getBoundingClientRect() },
        );
      }}
      onToggleSubsteps={() =>
        setCollapsedSubsteps(prev => ({ ...prev, [task.id]: !prev[task.id] }))
      }
      onUpdateTask={patch => onUpdateTask(task.id, patch)}
      onDeleteTask={() => onDeleteTask(task.id)}
      onReorderTask={dir => onReorderTask(task.id, dir)}
      onFocusTask={() => onFocusTask(task.id)}
      onPauseTimer={onPauseTimer}
      onArmDelete={() => timers.armDelete(task.id)}
      onConfirmDelete={() => timers.confirmDelete(task.id)}
    />
  );

  const tagTarget = tagDropdown
    ? (state.tasks.find(t => t.id === tagDropdown.taskId) ?? null)
    : null;

  return (
    <>
      <QuickAddTaskBar
        inputRef={inputRef}
        allTags={allTags}
        selectedTag={selectedTag}
        onAddTask={onAddTask}
      />
      <TagFilterStrip tags={allTags} selectedTag={selectedTag} onSelect={setSelectedTag} />
      <div className={`surface-group ${drag.drag?.active ? 'is-dragging-list' : ''}`}>
        {drag.displayedActiveTasks.length === 0 ? (
          <div className="empty-state">All clear. Type above to add what's next.</div>
        ) : (
          drag.displayedActiveTasks.map(renderSlot)
        )}
      </div>

      <CompletedTasksAccordion
        count={doneTasks.length}
        open={showCompleted}
        pulseKey={timers.completedPulseKey}
        onToggle={() => setShowCompleted(v => !v)}
      >
        {doneTasks.map(renderSlot)}
      </CompletedTasksAccordion>

      {drag.drag?.active && <FloatingDragOverlay drag={drag.drag} />}

      {tagDropdown && tagTarget && (
        <TagPopover
          anchorRect={tagDropdown.rect}
          currentTag={tagTarget.tag}
          allTags={allTags}
          getTagColor={getTagColor}
          onSelect={tag => {
            void onUpdateTask(tagTarget.id, { tag });
            setTagDropdown(null);
          }}
          onClose={() => setTagDropdown(null)}
        />
      )}
    </>
  );
};
