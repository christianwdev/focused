import type React from 'react';
import type { TaskItem } from '../../../shared/types';
import { useFocused } from '../../context/FocusedContext';
import type { FloatingDragState } from '../../hooks/usePointerDrag';
import { TaskEditorCard } from '../TaskEditorCard';
import { TaskRow } from './TaskRow';

export interface ChecklistRowUiState {
  editingTaskId: string | null;
  completingIds: Record<string, boolean>;
  collapsedSubsteps: Record<string, boolean>;
  tagDropdownTaskId: string | null;
  confirmDeleteId: string | null;
  drag: FloatingDragState | null;
}

interface TaskItemSlotProps {
  task: TaskItem;
  allTags: string[];
  ui: ChecklistRowUiState;
  setRowRef: (el: HTMLDivElement | null) => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onToggleComplete: () => void;
  onEditClick: () => void;
  onCloseEdit: () => void;
  onOpenTagPicker: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onToggleSubsteps: () => void;
  onArmDelete: () => void;
  onConfirmDelete: () => Promise<void>;
}

export function TaskItemSlot({
  task,
  allTags,
  ui,
  setRowRef,
  onPointerDown,
  onToggleComplete,
  onEditClick,
  onCloseEdit,
  onOpenTagPicker,
  onToggleSubsteps,
  onArmDelete,
  onConfirmDelete,
}: TaskItemSlotProps) {
  const { state } = useFocused();
  const isCompleting = ui.completingIds[task.id] ?? false;
  const isActiveTask = state.timer.activeTaskId === task.id && !task.completed && !isCompleting;
  const isRunningThis = isActiveTask && state.timer.running;

  if (ui.editingTaskId === task.id && !isCompleting) {
    return (
      <TaskEditorCard
        task={task}
        allTags={allTags}
        isRunningThis={isRunningThis}
        onClose={onCloseEdit}
      />
    );
  }

  if (ui.drag?.active && ui.drag.task.id === task.id) {
    return (
      <div className="drag-slot-placeholder" style={{ height: Math.max(44, ui.drag.height) }} />
    );
  }

  return (
    <TaskRow
      task={task}
      flags={{
        isCompleting,
        isActiveTask,
        isRunningThis,
        isPickingTag: ui.tagDropdownTaskId === task.id,
        substepsCollapsed: ui.collapsedSubsteps[task.id] ?? false,
        confirmingDelete: ui.confirmDeleteId === task.id,
      }}
      setRowRef={setRowRef}
      onPointerDown={onPointerDown}
      onToggleComplete={onToggleComplete}
      onEditClick={onEditClick}
      onOpenTagPicker={onOpenTagPicker}
      onToggleSubstepsCollapsed={onToggleSubsteps}
      onArmDelete={onArmDelete}
      onConfirmDelete={onConfirmDelete}
    />
  );
}
