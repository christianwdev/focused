import type React from 'react';
import { Pause, Play, Star, Trash2 } from 'lucide-react';
import type { TaskItem } from '../../../shared/types';

function getFocusPillClass(isRunningThis: boolean, isActiveTask: boolean): string {
  if (isRunningThis) return 'running';
  if (isActiveTask) return 'selected';
  return '';
}

function getFocusPillTitle(isRunningThis: boolean, isActiveTask: boolean): string {
  if (isRunningThis) return 'Pause focus timer';
  if (isActiveTask) return 'Start timer on this task';
  return 'Switch focus to this task';
}

function getFocusPillLabel(
  isRunningThis: boolean,
  isActiveTask: boolean,
  elapsedSeconds: number,
): string {
  if (isRunningThis) return 'Pause';
  if (!isActiveTask) return 'Focus';
  return elapsedSeconds > 0 ? 'Resume' : 'Start';
}

interface TaskRowActionsProps {
  task: TaskItem;
  isActiveTask: boolean;
  isRunningThis: boolean;
  elapsedSeconds: number;
  confirmingDelete: boolean;
  onFocusTask: () => Promise<void>;
  onPauseTimer: () => Promise<void>;
  onTogglePin: () => Promise<void>;
  onArmDelete: () => void;
  onConfirmDelete: () => Promise<void>;
  onDeleteCompleted: () => Promise<void>;
}

export const TaskRowActions: React.FC<TaskRowActionsProps> = ({
  task,
  isActiveTask,
  isRunningThis,
  elapsedSeconds,
  confirmingDelete,
  onFocusTask,
  onPauseTimer,
  onTogglePin,
  onArmDelete,
  onConfirmDelete,
  onDeleteCompleted,
}) => {
  if (task.completed) {
    return (
      <div className="task-focus-actions">
        <button
          type="button"
          className="icon-btn danger"
          onClick={e => {
            e.stopPropagation();
            void onDeleteCompleted();
          }}
          title="Delete completed task"
        >
          <Trash2 size={12} />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`task-focus-actions ${isRunningThis || confirmingDelete ? 'always-visible' : ''}`}
    >
      {confirmingDelete ? (
        <button
          type="button"
          className="row-delete-confirm"
          onClick={e => {
            e.stopPropagation();
            void onConfirmDelete();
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
            className={`row-focus-pill ${getFocusPillClass(isRunningThis, isActiveTask)}`}
            onClick={e => {
              e.stopPropagation();
              void (isRunningThis ? onPauseTimer() : onFocusTask());
            }}
            title={getFocusPillTitle(isRunningThis, isActiveTask)}
          >
            {isRunningThis ? <Pause size={10} /> : <Play size={10} style={{ marginLeft: 1 }} />}
            <span>{getFocusPillLabel(isRunningThis, isActiveTask, elapsedSeconds)}</span>
          </button>

          <button
            type="button"
            className={`icon-btn star-hover-btn ${task.pinned ? 'active' : ''}`}
            style={task.pinned ? { color: '#f5a524' } : undefined}
            onClick={e => {
              e.stopPropagation();
              void onTogglePin();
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
              onArmDelete();
            }}
            title="Delete task"
          >
            <Trash2 size={12} />
          </button>
        </>
      )}
    </div>
  );
};
