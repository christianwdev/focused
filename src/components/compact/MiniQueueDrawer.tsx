import { useActionMenu } from '../ActionMenu';
import { CheckCircle2, GripVertical, Play } from 'lucide-react';
import { useMiniDragMotion } from '../../hooks/useMiniDragMotion';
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

function MiniFocusAction({
  task,
  isCompleting,
  onFocusTask,
}: {
  task: TaskItem;
  isCompleting: boolean;
  onFocusTask: MiniQueueDrawerProps['onFocusTask'];
}) {
  return (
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
  );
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
      holdDrop: true,
      completingIds,
      editingTaskId: null,
      onUpdateTask,
      onReorderList,
    });

  const menu = useActionMenu();
  const positions = useMiniDragMotion(displayedActiveTasks, rowRefs, drag);

  if (tasks.length === 0) return null;

  return (
    <div className="mini-drawer-wrap open">
      <div className="mini-drawer-inner">
        <div className="mini-drawer">
          {tasks.map((task, idx) => {
            const lifted = Boolean(drag?.active && drag.task.id === task.id);
            const position = positions.get(task.id) ?? idx;
            const isCompleting = completingIds[task.id] ?? false;
            const tierClass = position < 2 ? `fade-tier-${String(position)}` : 'fade-tier-2';

            return (
              <div
                key={task.id}
                ref={el => {
                  rowRefs.current[task.id] = el;
                }}
                className="mini-queue-slot"
                style={{ order: position }}
                data-target={lifted}
              >
                <div
                  data-dragging={lifted}
                  onContextMenu={e =>
                    menu(e, [
                      { label: 'Focus', icon: Play, run: () => onFocusTask(task.id) },
                      { label: 'Complete', icon: CheckCircle2, run: () => onCompleteTask(task) },
                    ])
                  }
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
                  <MiniFocusAction
                    task={task}
                    isCompleting={isCompleting}
                    onFocusTask={onFocusTask}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
