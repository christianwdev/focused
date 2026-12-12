import { useTaskMenu } from '../WorkspaceActions';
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
import type { TaskItem } from '../../../shared/types';
import { useFocused } from '../../context/FocusedContext';
import { formatDurationCompact } from '../../utils/format';
import { repeatLabel, repeatMask } from '../../utils/tasks';
import { getTagColor } from '../../utils/tags';
import {
  getSubstepKeys,
  parseTaskNotes,
  serializeTaskNotes,
  type SubStep,
} from '../../utils/taskNotes';
import { CompletionCheck } from '../CompletionCheck';
import { StepText } from './StepText';
import { TaskRowActions } from './TaskRowActions';

function TaskSubstepsTree({
  steps,
  onToggleStep,
  onRename,
}: {
  steps: SubStep[];
  onRename: (index: number, text: string) => void;
  onToggleStep: (idx: number) => Promise<void>;
}) {
  const stepKeys = getSubstepKeys(steps);

  return (
    <div className="inline-substeps-tree">
      {steps.map((step, idx) => (
        <div key={stepKeys[idx]} className={`inline-substep-item ${step.done ? 'done' : ''}`}>
          <button
            type="button"
            aria-label={step.done ? 'Reopen ' + step.text : 'Complete ' + step.text}
            className={`substep-check ${step.done ? 'checked' : ''}`}
            onClick={() => onToggleStep(idx)}
          >
            {step.done && <Check size={8} strokeWidth={3.2} />}
          </button>
          <StepText
            className="inline-substep-text"
            text={step.text}
            onRename={text => onRename(idx, text)}
          />
        </div>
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
  const repeat = repeatLabel(repeatMask(task));

  return (
    <div className="task-meta">
      {task.pinned && !task.completed && (
        <span className="star-mark" title="Top priority">
          <Star size={10} fill="currentColor" />
        </span>
      )}

      {repeat && (
        <span className="daily-pill" title={repeat}>
          <Repeat size={9} />
          {repeat.length > 9 ? 'Custom' : repeat}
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
          <span className="tag-text" title={task.tag}>
            {task.tag}
          </span>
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

interface TaskRowFlags {
  isCompleting: boolean;
  isActiveTask: boolean;
  isRunningThis: boolean;
  isPickingTag: boolean;
  substepsCollapsed: boolean;
  confirmingDelete: boolean;
}

interface TaskRowProps {
  task: TaskItem;
  flags: TaskRowFlags;
  setRowRef: (el: HTMLDivElement | null) => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onToggleComplete: () => void;
  onEditClick: () => void;
  onOpenTagPicker: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onToggleSubstepsCollapsed: () => void;
  onArmDelete: () => void;
  onConfirmDelete: () => Promise<void>;
}

export function TaskRow({
  task,
  flags,
  setRowRef,
  onPointerDown,
  onToggleComplete,
  onEditClick,
  onOpenTagPicker,
  onToggleSubstepsCollapsed,
  onArmDelete,
  onConfirmDelete,
}: TaskRowProps) {
  const { state, actions } = useFocused();
  const menu = useTaskMenu();
  const parsedNotes = parseTaskNotes(task.notes);
  const firstNoteLine = parsedNotes.body.split(/\r?\n/).find(l => l.trim()) ?? '';
  const doneStepsCount = parsedNotes.steps.filter(s => s.done).length;
  const totalStepsCount = parsedNotes.steps.length;

  const rowClass = [
    'task-row-item',
    flags.isActiveTask ? 'active-focus' : '',
    task.completed ? 'done' : '',
    flags.isCompleting ? 'completing' : '',
    flags.isPickingTag ? 'expanded' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const handleToggleSubstep = async (stepIdx: number) => {
    const nextSteps = parsedNotes.steps.map((s, idx) =>
      idx === stepIdx ? { ...s, done: !s.done } : s,
    );

    await actions.updateTask(task.id, { notes: serializeTaskNotes(parsedNotes.body, nextSteps) });
  };

  return (
    <div
      ref={setRowRef}
      onPointerDown={onPointerDown}
      className={rowClass}
      onContextMenu={e => {
        if (e.target instanceof Element && !e.target.closest('input,textarea'))
          menu(e, task, onEditClick);
      }}
      role="presentation"
      onClick={event => {
        if (
          event.target instanceof Element &&
          !event.target.closest('button,input,textarea,select,a,.drag-grip,.inline-substeps-tree')
        )
          onEditClick();
      }}
    >
      <div className="task-main">
        {!task.completed && (
          <span className="drag-grip" title="Drag to reorder">
            <GripVertical size={12} />
          </span>
        )}

        <CompletionCheck
          checked={task.completed}
          completing={flags.isCompleting}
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
            substepsCollapsed={flags.substepsCollapsed}
            onOpenTagPicker={onOpenTagPicker}
            onToggleSubstepsCollapsed={onToggleSubstepsCollapsed}
          />
        </div>

        <TaskRowActions
          task={task}
          isActiveTask={flags.isActiveTask}
          isRunningThis={flags.isRunningThis}
          elapsedSeconds={state.timer.elapsedSeconds}
          confirmingDelete={flags.confirmingDelete}
          onFocusTask={() => actions.startTimer(task.id)}
          onPauseTimer={actions.pauseTimer}
          onTogglePin={() => actions.updateTask(task.id, { pinned: !task.pinned })}
          onArmDelete={onArmDelete}
          onConfirmDelete={onConfirmDelete}
          onDeleteCompleted={() => actions.deleteTask(task.id)}
        />
      </div>

      {totalStepsCount > 0 && !task.completed && !flags.substepsCollapsed && (
        <TaskSubstepsTree
          steps={parsedNotes.steps}
          onToggleStep={handleToggleSubstep}
          onRename={(i, text) =>
            actions.updateTask(task.id, {
              notes: serializeTaskNotes(
                parsedNotes.body,
                parsedNotes.steps.map((s, j) => (i === j ? { ...s, text } : s)),
              ),
            })
          }
        />
      )}
    </div>
  );
}
