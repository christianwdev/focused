import type React from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  GripVertical,
  ListChecks,
  Repeat,
  Star,
} from 'lucide-react';
import type { TaskItem, TaskPatch } from '../../../shared/types';
import { formatDurationCompact } from '../../utils/format';
import { getTagColor } from '../../utils/tags';
import { getSubstepKeys, parseTaskNotes, type SubStep } from '../../utils/taskNotes';
import { CompletionCheck } from '../CompletionCheck';
import { TaskRowActions } from './TaskRowActions';

function TaskSubstepsTree({
  steps,
  onToggleStep,
}: {
  steps: SubStep[];
  onToggleStep: (idx: number) => Promise<void>;
}) {
  const stepKeys = getSubstepKeys(steps);

  return (
    <div className="inline-substeps-tree">
      {steps.map((step, idx) => (
        <button
          key={stepKeys[idx]}
          type="button"
          className={`inline-substep-item ${step.done ? 'done' : ''}`}
          onClick={() => onToggleStep(idx)}
        >
          <span className={`substep-check ${step.done ? 'checked' : ''}`}>
            {step.done && <Check size={8} strokeWidth={3.2} />}
          </span>
          <span className="inline-substep-text">{step.text}</span>
        </button>
      ))}
    </div>
  );
}

interface TaskMetaRowProps {
  task: TaskItem;
  doneStepsCount: number;
  totalStepsCount: number;
  substepsCollapsed: boolean;
  onOpenTagPicker: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onToggleSubstepsCollapsed: () => void;
}

function TaskMetaRow({
  task,
  doneStepsCount,
  totalStepsCount,
  substepsCollapsed,
  onOpenTagPicker,
  onToggleSubstepsCollapsed,
}: TaskMetaRowProps) {
  return (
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

      {task.tag && (
        <button
          type="button"
          className="project-tag-btn"
          onClick={onOpenTagPicker}
          title="Change or remove project tag"
        >
          <span className="p-dot" style={{ background: getTagColor(task.tag) }} />
          {task.tag}
        </button>
      )}

      {!task.tag && !task.completed && (
        <button
          type="button"
          className="add-tag-ghost"
          onClick={onOpenTagPicker}
          title="Assign project tag"
        >
          + tag
        </button>
      )}

      {totalStepsCount > 0 && (
        <button
          type="button"
          className={`steps-progress-pill ${doneStepsCount === totalStepsCount ? 'all-done' : ''}`}
          onClick={e => {
            e.stopPropagation();
            onToggleSubstepsCollapsed();
          }}
          title={substepsCollapsed ? 'Show sub-steps' : 'Hide sub-steps'}
        >
          <ListChecks size={10} />
          <span className="tabular">
            {doneStepsCount}/{totalStepsCount}
          </span>
          {substepsCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
        </button>
      )}

      {task.totalSeconds > 0 && (
        <span className="task-duration tabular">
          <Clock size={10} />
          {formatDurationCompact(task.totalSeconds)}
        </span>
      )}
    </div>
  );
}

interface TaskRowProps {
  task: TaskItem;
  isCompleting: boolean;
  isActiveTask: boolean;
  isRunningThis: boolean;
  isPickingTag: boolean;
  substepsCollapsed: boolean;
  confirmingDelete: boolean;
  elapsedSeconds: number;
  setRowRef: (el: HTMLDivElement | null) => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onToggleComplete: () => void;
  onEditClick: () => void;
  onOpenTagPicker: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onToggleSubstepsCollapsed: () => void;
  onToggleSubstep: (stepIndex: number) => Promise<void>;
  onUpdateTask: (patch: TaskPatch) => Promise<void>;
  onFocusTask: () => Promise<void>;
  onPauseTimer: () => Promise<void>;
  onArmDelete: () => void;
  onConfirmDelete: () => Promise<void>;
  onDeleteCompleted: () => Promise<void>;
}

export function TaskRow({
  task,
  isCompleting,
  isActiveTask,
  isRunningThis,
  isPickingTag,
  substepsCollapsed,
  confirmingDelete,
  elapsedSeconds,
  setRowRef,
  onPointerDown,
  onToggleComplete,
  onEditClick,
  onOpenTagPicker,
  onToggleSubstepsCollapsed,
  onToggleSubstep,
  onUpdateTask,
  onFocusTask,
  onPauseTimer,
  onArmDelete,
  onConfirmDelete,
  onDeleteCompleted,
}: TaskRowProps) {
  const parsedNotes = parseTaskNotes(task.notes);
  const firstNoteLine = parsedNotes.body.split(/\r?\n/).find(l => l.trim()) ?? '';
  const doneStepsCount = parsedNotes.steps.filter(s => s.done).length;
  const totalStepsCount = parsedNotes.steps.length;

  const rowClass = [
    'task-row-item',
    isActiveTask ? 'active-focus' : '',
    task.completed ? 'done' : '',
    isCompleting ? 'completing' : '',
    isPickingTag ? 'expanded' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={setRowRef} onPointerDown={onPointerDown} className={rowClass}>
      <div className="task-main">
        {!task.completed && (
          <span className="drag-grip" title="Drag to reorder">
            <GripVertical size={12} />
          </span>
        )}

        <CompletionCheck
          checked={task.completed}
          completing={isCompleting}
          title={task.completed ? 'Mark incomplete' : 'Complete'}
          onClick={onToggleComplete}
        />

        <div className="task-text-col">
          <button
            type="button"
            className="task-name"
            onClick={onEditClick}
            title="Click to edit notes, sub-steps & details"
          >
            <span className="task-name-wrap">{task.title}</span>
          </button>

          {firstNoteLine && !task.completed && (
            <button type="button" className="task-note-preview" onClick={onEditClick}>
              {firstNoteLine}
            </button>
          )}

          <TaskMetaRow
            task={task}
            doneStepsCount={doneStepsCount}
            totalStepsCount={totalStepsCount}
            substepsCollapsed={substepsCollapsed}
            onOpenTagPicker={onOpenTagPicker}
            onToggleSubstepsCollapsed={onToggleSubstepsCollapsed}
          />
        </div>

        <TaskRowActions
          task={task}
          isActiveTask={isActiveTask}
          isRunningThis={isRunningThis}
          elapsedSeconds={elapsedSeconds}
          confirmingDelete={confirmingDelete}
          onFocusTask={onFocusTask}
          onPauseTimer={onPauseTimer}
          onTogglePin={() => onUpdateTask({ pinned: !task.pinned })}
          onArmDelete={onArmDelete}
          onConfirmDelete={onConfirmDelete}
          onDeleteCompleted={onDeleteCompleted}
        />
      </div>

      {totalStepsCount > 0 && !task.completed && !substepsCollapsed && (
        <TaskSubstepsTree steps={parsedNotes.steps} onToggleStep={onToggleSubstep} />
      )}
    </div>
  );
}
