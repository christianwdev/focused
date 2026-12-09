import type React from 'react';
import type { TaskItem } from '../../../shared/types';
import { getTagColor } from '../../utils/tags';
import { CompletionCheck } from '../CompletionCheck';

interface MiniQueueDrawerProps {
  tasks: TaskItem[];
  open: boolean;
  completingIds: Record<string, boolean>;
  onFocusTask: (taskId: string) => Promise<void>;
  onCompleteTask: (task: TaskItem) => void;
}

export const MiniQueueDrawer: React.FC<MiniQueueDrawerProps> = ({
  tasks,
  open,
  completingIds,
  onFocusTask,
  onCompleteTask,
}) => {
  if (tasks.length === 0) return null;

  return (
    <div className={`mini-drawer-wrap ${open ? 'open' : ''}`}>
      <div className="mini-drawer-inner">
        <div className="mini-drawer">
          {tasks.map((task, idx) => {
            const isCompleting = completingIds[task.id] ?? false;
            const tierClass = idx < 2 ? `fade-tier-${String(idx)}` : 'fade-tier-2';

            return (
              <div
                key={task.id}
                className={`mini-queue-row ${tierClass} ${isCompleting ? 'completing' : ''}`}
                onClick={e => {
                  if (e.target instanceof HTMLElement && e.target.closest('button')) return;
                  void onFocusTask(task.id);
                }}
                title="Click to focus this task"
              >
                <CompletionCheck
                  completing={isCompleting}
                  size="compact"
                  title="Complete task"
                  onClick={() => onCompleteTask(task)}
                />

                {task.tag && (
                  <span className="p-dot" style={{ background: getTagColor(task.tag) }} />
                )}

                <span className="mini-queue-title">
                  <span className="task-name-wrap">{task.title}</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
