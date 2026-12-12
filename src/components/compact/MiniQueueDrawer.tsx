import { GripVertical, Play } from 'lucide-react';
import { usePointerDrag } from '../../hooks/usePointerDrag';
import type { TaskItem, TaskPatch } from '../../../shared/types';
import { getTagColor } from '../../utils/tags';
import { CompletionCheck } from '../CompletionCheck';

interface MiniQueueDrawerProps {
  tasks: TaskItem[];
  onUpdateTask: (id: string, patch: TaskPatch) => Promise<void>;
  onReorderList: (ids: string[]) => Promise<void>;
  completingIds: Record<string, boolean>;
  onFocusTask: (taskId: string) => Promise<void>;
  onCompleteTask: (task: TaskItem) => void;
}

export function MiniQueueDrawer({
  tasks,
  onUpdateTask,
  onReorderList,
  completingIds,
  onFocusTask,
  onCompleteTask,
}: MiniQueueDrawerProps) {
  const { drag, displayedActiveTasks, rowRefs, suppressClickUntilRef, startPointerDrag } =
    usePointerDrag({
      activeTasks: tasks,
      completingIds,
      editingTaskId: null,
      onUpdateTask,
      onReorderList,
    });

  if (tasks.length === 0) return null;

  return (
    <div className="mini-drawer-wrap open">
      <div className="mini-drawer-inner">
        <div className="mini-drawer">
          {displayedActiveTasks.map((task, idx) => {
            const isCompleting = completingIds[task.id] ?? false;
            const tierClass = idx < 2 ? `fade-tier-${String(idx)}` : 'fade-tier-2';

            return (
              <div
                key={task.id}
                ref={el => {
                  rowRefs.current[task.id] = el;
                }}
                data-dragging={drag?.active && drag.task.id === task.id}
                onMouseDown={e => e.preventDefault()}
                onPointerDown={e => startPointerDrag(e, task, idx)}
                className={`mini-queue-row ${tierClass} ${isCompleting ? 'completing' : ''}`}
              >
                <span className="mini-grip" title="Drag to reorder">
                  <GripVertical size={13} />
                </span>
                <CompletionCheck
                  completing={isCompleting}
                  size="compact"
                  title="Complete task"
                  onClick={() => onCompleteTask(task)}
                />

                {task.tag && (
                  <span className="p-dot" style={{ background: getTagColor(task.tag) }} />
                )}

                <button
                  type="button"
                  data-drag-title=""
                  className="mini-queue-title"
                  onClick={event => {
                    if (event.detail === 0 || Date.now() >= suppressClickUntilRef.current)
                      return onFocusTask(task.id);

                    return undefined;
                  }}
                  title={task.title}
                  disabled={isCompleting}
                >
                  <span className="task-name-wrap">{task.title}</span>
                </button>
                <div className="mini-queue-actions">
                  <button
                    type="button"
                    className="row-focus-pill mini-focus-btn"
                    title="Focus task"
                    aria-label={'Focus ' + task.title}
                    disabled={isCompleting}
                    onClick={() => onFocusTask(task.id)}
                  >
                    <Play size={10} className="icon-play-nudge" />
                    Focus
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
