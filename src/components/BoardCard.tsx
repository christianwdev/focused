import { useTaskMenu } from './WorkspaceActions';
import { useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  GripVertical,
  ListChecks,
  Pause,
  Play,
  Repeat,
  Star,
} from 'lucide-react';
import type { TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { formatDurationCompact } from '../utils/format';
import { getTagColor } from '../utils/tags';
import { noteExcerpt, parseTaskNotes } from '../utils/taskNotes';
import { repeatLabel, repeatMask } from '../utils/tasks';
import { MoveTask } from './MoveTask';
import { getTagAnchor, TagPopover, type TagAnchor } from './TagPopover';

function CardControls({ task, lists }: { task: TaskItem; lists: string[] }) {
  const { actions } = useFocused();
  const [anchor, setAnchor] = useState<TagAnchor | null>(null);
  const label = task.tag || 'Unsorted';

  return (
    <div className="board-controls">
      <span className="board-grip" title="Drag to move">
        <GripVertical size={15} />
      </span>
      <button
        type="button"
        className="board-tag"
        aria-label={'Move to list, currently ' + label}
        title={label}
        aria-expanded={Boolean(anchor)}
        onClick={e => setAnchor(anchor ? null : getTagAnchor(e.currentTarget))}
      >
        <span className="p-dot" />
        <span>{label}</span>
        <ChevronDown size={12} />
      </button>
      {anchor && (
        <TagPopover
          anchor={anchor}
          currentTag={task.tag}
          allTags={lists.filter(Boolean)}
          getTagColor={getTagColor}
          onClose={() => setAnchor(null)}
          onSelect={tag => {
            setAnchor(null);

            if (tag !== task.tag) actions.updateTask(task.id, { tag }).catch(console.error);
          }}
        />
      )}
      <div className="board-actions">
        <MoveTask task={task} />
        <button
          type="button"
          title={task.pinned ? 'Unpin priority' : 'Star as priority'}
          className="icon-btn board-star"
          aria-pressed={task.pinned}
          onClick={() => actions.updateTask(task.id, { pinned: !task.pinned })}
        >
          <Star size={15} fill={task.pinned ? 'currentColor' : 'none'} />
        </button>
      </div>
    </div>
  );
}

function CardStatus({
  task,
  steps,
  done,
  onEdit,
}: {
  task: TaskItem;
  steps: number;
  done: number;
  onEdit: () => void;
}) {
  const { state, actions } = useFocused();
  const running = state.timer.running && state.timer.activeTaskId === task.id;
  const schedule = repeatLabel(repeatMask(task));

  if (task.completed && !task.totalSeconds && !steps && !schedule) return null;

  return (
    <div className="board-status">
      {steps > 0 && (
        <button type="button" className="board-steps" onClick={onEdit} title="Edit steps">
          <ListChecks size={15} />
          {done}/{steps}
          <span>
            <span style={{ width: Math.round((100 * done) / steps) + '%' }} />
          </span>
        </button>
      )}
      {task.totalSeconds > 0 && (
        <span title="Time tracked">
          <Clock size={13} />
          {formatDurationCompact(task.totalSeconds)}
        </span>
      )}
      {schedule && (
        <span title={schedule} aria-label={schedule}>
          <Repeat size={14} />
        </span>
      )}
      {!task.completed && (
        <button
          type="button"
          className="board-focus"
          aria-pressed={running}
          onClick={running ? actions.pauseTimer : () => actions.startTimer(task.id)}
        >
          {running ? <Pause size={12} /> : <Play size={12} />}
          {running ? 'Pause' : 'Focus'}
        </button>
      )}
    </div>
  );
}

export function BoardCard({
  task,
  lists,
  onEdit,
}: {
  task: TaskItem;
  lists: string[];
  onEdit: () => void;
}) {
  const { actions } = useFocused();
  const menu = useTaskMenu();
  const { body, steps } = parseTaskNotes(task.notes);
  const done = steps.filter(s => s.done).length;

  return (
    <article
      className="board-card"
      data-completed={task.completed}
      data-card={task.id}
      onContextMenu={e => menu(e, task, onEdit)}
      data-rank={Number(task.completed) * 2 + Number(!task.pinned)}
    >
      <CardControls task={task} lists={lists} />
      <div className="board-task">
        <button
          type="button"
          className={task.completed ? 'check-ring checked' : 'check-ring'}
          aria-label={'Complete ' + task.title}
          aria-pressed={task.completed}
          onClick={() => actions.updateTask(task.id, { completed: !task.completed })}
        >
          {task.completed && <Check size={10} />}
        </button>
        <button type="button" className="board-name" onClick={onEdit}>
          {task.title}
        </button>
      </div>
      {body && (
        <button type="button" className="board-snippet" onClick={onEdit}>
          {noteExcerpt(body)}
        </button>
      )}
      <CardStatus task={task} steps={steps.length} done={done} onEdit={onEdit} />
    </article>
  );
}
