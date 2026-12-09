import type React from 'react';
import type { AppState, TaskItem, TaskPatch } from '../../../shared/types';
import type { FloatingDragState } from '../../hooks/usePointerDrag';
import { getTagColor } from '../../utils/tags';
import { parseTaskNotes, serializeTaskNotes } from '../../utils/taskNotes';
import { TaskEditorCard } from '../TaskEditorCard';
import { TaskRow } from './TaskRow';

interface TaskItemSlotProps {
  task: TaskItem;
  state: AppState;
  allTags: string[];
  editingTaskId: string | null;
  completingIds: Record<string, boolean>;
  collapsedSubsteps: Record<string, boolean>;
  tagDropdownTaskId: string | null;
  confirmDeleteId: string | null;
  drag: FloatingDragState | null;
  setRowRef: (el: HTMLDivElement | null) => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onToggleComplete: () => void;
  onEditClick: () => void;
  onCloseEdit: () => void;
  onOpenTagPicker: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onToggleSubsteps: () => void;
  onUpdateTask: (patch: TaskPatch) => Promise<void>;
  onDeleteTask: () => Promise<void>;
  onReorderTask: (dir: 'up' | 'down') => Promise<void>;
  onFocusTask: () => Promise<void>;
  onPauseTimer: () => Promise<void>;
  onArmDelete: () => void;
  onConfirmDelete: () => Promise<void>;
}

export const TaskItemSlot: React.FC<TaskItemSlotProps> = ({
  task,
  state,
  allTags,
  editingTaskId,
  completingIds,
  collapsedSubsteps,
  tagDropdownTaskId,
  confirmDeleteId,
  drag,
  setRowRef,
  onPointerDown,
  onToggleComplete,
  onEditClick,
  onCloseEdit,
  onOpenTagPicker,
  onToggleSubsteps,
  onUpdateTask,
  onDeleteTask,
  onReorderTask,
  onFocusTask,
  onPauseTimer,
  onArmDelete,
  onConfirmDelete,
}) => {
  const isCompleting = completingIds[task.id] ?? false;
  const isActiveTask = state.timer.activeTaskId === task.id && !task.completed && !isCompleting;
  const isRunningThis = isActiveTask && state.timer.running;

  if (editingTaskId === task.id && !isCompleting) {
    return (
      <TaskEditorCard
        task={task}
        allTags={allTags}
        getTagColor={getTagColor}
        isRunningThis={isRunningThis}
        onUpdate={onUpdateTask}
        onDelete={async () => {
          onCloseEdit();
          await onDeleteTask();
        }}
        onReorder={onReorderTask}
        onFocus={onFocusTask}
        onPause={onPauseTimer}
        onClose={onCloseEdit}
      />
    );
  }

  if (drag?.active && drag.task.id === task.id) {
    return <div className="drag-slot-placeholder" style={{ height: Math.max(44, drag.height) }} />;
  }

  return (
    <TaskRow
      task={task}
      isCompleting={isCompleting}
      isActiveTask={isActiveTask}
      isRunningThis={isRunningThis}
      isPickingTag={tagDropdownTaskId === task.id}
      substepsCollapsed={collapsedSubsteps[task.id] ?? false}
      confirmingDelete={confirmDeleteId === task.id}
      elapsedSeconds={state.timer.elapsedSeconds}
      setRowRef={setRowRef}
      onPointerDown={onPointerDown}
      onToggleComplete={onToggleComplete}
      onEditClick={onEditClick}
      onOpenTagPicker={onOpenTagPicker}
      onToggleSubstepsCollapsed={onToggleSubsteps}
      onToggleSubstep={async stepIdx => {
        const parsed = parseTaskNotes(task.notes);
        const nextSteps = parsed.steps.map((s, idx) =>
          idx === stepIdx ? { ...s, done: !s.done } : s,
        );
        await onUpdateTask({ notes: serializeTaskNotes(parsed.body, nextSteps) });
      }}
      onUpdateTask={onUpdateTask}
      onFocusTask={onFocusTask}
      onPauseTimer={onPauseTimer}
      onArmDelete={onArmDelete}
      onConfirmDelete={onConfirmDelete}
      onDeleteCompleted={onDeleteTask}
    />
  );
};
