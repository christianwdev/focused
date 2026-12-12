import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { useChecklistTimers } from '../hooks/useChecklistTimers';
import { usePointerDrag } from '../hooks/usePointerDrag';
import { getTagColor } from '../utils/tags';
import { projectTasks, compareOpenTasks } from '../utils/tasks';
import { FloatingDragOverlay } from './checklist/FloatingDragOverlay';
import { QuickAddTaskBar } from './checklist/QuickAddTaskBar';
import { type ChecklistRowUiState, TaskItemSlot } from './checklist/TaskItemSlot';
import { TagPopover } from './TagPopover';

function partitionTasks(tasks: TaskItem[], selectedTag: string, lists: string[]) {
  const tagSet = new Set<string>(lists);

  for (const t of tasks) if (t.tag) tagSet.add(t.tag);
  const allTags = Array.from(tagSet).toSorted((a, b) => a.localeCompare(b));
  const filtered = tasks.filter(t => !tagSet.has(selectedTag) || t.tag === selectedTag);

  return {
    allTags,
    activeTasks: filtered.filter(t => !t.completed).toSorted(compareOpenTasks),
    doneTasks: filtered
      .filter(t => t.completed)
      .toSorted((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')),
  };
}

interface TagFilterStripProps {
  tags: string[];
  selectedTag: string;
  onSelect: (tag: string) => void;
}

function TagFilterStrip({ tags, selectedTag, onSelect }: TagFilterStripProps) {
  if (tags.length === 0) return null;

  return (
    <div className="project-filter-strip">
      <button
        type="button"
        className={`chip ${selectedTag === '' ? 'active' : ''}`}
        onClick={() => onSelect('')}
      >
        All
      </button>

      {tags.map(tag => (
        <button
          key={tag}
          type="button"
          className={`chip ${selectedTag === tag ? 'active' : ''}`}
          onClick={() => onSelect(selectedTag === tag ? '' : tag)}
        >
          <span className="p-dot" style={{ background: getTagColor(tag) }} />
          <span className="tag-text" title={tag}>
            {tag}
          </span>
        </button>
      ))}
    </div>
  );
}

interface CompletedTasksAccordionProps {
  count: number;
  open: boolean;
  pulseKey: number;
  onToggle: () => void;
  children: React.ReactNode;
}

function CompletedTasksAccordion({
  count,
  open,
  pulseKey,
  onToggle,
  children,
}: CompletedTasksAccordionProps) {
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

      {open && <div className="surface-group completed-accordion-list">{children}</div>}
    </div>
  );
}

export function ChecklistView() {
  const { state, actions } = useFocused();
  const [selectedTag, setSelectedTag] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [collapsedSubsteps, setCollapsedSubsteps] = useState<Record<string, boolean>>({});
  const [tagDropdown, setTagDropdown] = useState<{ taskId: string; rect: DOMRect } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const timers = useChecklistTimers({
    onUpdateTask: actions.updateTask,
    onDeleteTask: actions.deleteTask,
    onCloseEditIfMatches: id => setEditingTaskId(cur => (cur === id ? null : cur)),
  });

  const { allTags, activeTasks, doneTasks } = partitionTasks(
    projectTasks(state),
    selectedTag,
    state.projects.find(p => p.id === state.selectedProjectId)?.lists ?? [],
  );

  const drag = usePointerDrag({
    activeTasks,
    completingIds: timers.completingIds,
    editingTaskId,
    onUpdateTask: actions.updateTask,
    onReorderList: actions.reorderTasksList,
  });

  const { cancelDrag } = drag;
  const { setConfirmDeleteId } = timers;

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
  }, [cancelDrag, setConfirmDeleteId]);

  const rowUi: ChecklistRowUiState = {
    editingTaskId,
    completingIds: timers.completingIds,
    collapsedSubsteps,
    tagDropdownTaskId: tagDropdown?.taskId ?? null,
    confirmDeleteId: timers.confirmDeleteId,
    drag: drag.drag,
  };

  const renderSlot = (task: TaskItem, index: number) => (
    <TaskItemSlot
      key={task.id}
      task={task}
      allTags={allTags}
      ui={rowUi}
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
        const rect = e.currentTarget.getBoundingClientRect();

        setTagDropdown(cur => (cur?.taskId === task.id ? null : { taskId: task.id, rect }));
      }}
      onToggleSubsteps={() =>
        setCollapsedSubsteps(prev => ({ ...prev, [task.id]: !prev[task.id] }))
      }
      onArmDelete={() => timers.armDelete(task.id)}
      onConfirmDelete={() => timers.confirmDelete(task.id)}
    />
  );

  const tagTarget = tagDropdown
    ? (state.tasks.find(t => t.id === tagDropdown.taskId) ?? null)
    : null;

  return (
    <>
      {state.projects.length > 1 && (
        <select
          className="select-input project-select"
          aria-label="Current project"
          value={state.selectedProjectId}
          onChange={e => actions.editProject({ op: 'select', id: e.target.value })}
        >
          {state.projects.map(p => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
      <QuickAddTaskBar
        inputRef={inputRef}
        allTags={allTags}
        selectedTag={allTags.includes(selectedTag) ? selectedTag : ''}
        onAddTask={actions.addTask}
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
            actions.updateTask(tagTarget.id, { tag }).catch(console.error);
            setTagDropdown(null);
          }}
          onClose={() => setTagDropdown(null)}
        />
      )}
    </>
  );
}
