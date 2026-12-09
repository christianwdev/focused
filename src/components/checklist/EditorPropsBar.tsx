import { Clock, Pause, Play, Repeat, Star, Tag } from 'lucide-react';
import type { TaskItem, TaskPatch } from '../../../shared/types';
import { formatDurationCompact } from '../../utils/format';

interface EditorPropsBarProps {
  task: TaskItem;
  getTagColor: (tag: string) => string;
  isRunningThis: boolean;
  onToggleTagPicker: (rect: DOMRect) => void;
  onUpdate: (patch: TaskPatch) => Promise<void>;
  onFocus: () => Promise<void>;
  onPause: () => Promise<void>;
}

export function EditorPropsBar({
  task,
  getTagColor,
  isRunningThis,
  onToggleTagPicker,
  onUpdate,
  onFocus,
  onPause,
}: EditorPropsBarProps) {
  return (
    <div className="editor-props-row">
      <button
        type="button"
        className={`editor-prop-chip ${task.tag ? 'has-val' : ''}`}
        onClick={e => onToggleTagPicker(e.currentTarget.getBoundingClientRect())}
      >
        {task.tag ? (
          <>
            <span className="p-dot" style={{ background: getTagColor(task.tag) }} />
            {task.tag}
          </>
        ) : (
          <>
            <Tag size={10} />
            Add tag
          </>
        )}
      </button>

      <button
        type="button"
        className={`editor-prop-chip ${task.pinned ? 'amber' : ''}`}
        onClick={() => onUpdate({ pinned: !task.pinned })}
      >
        <Star size={10} fill={task.pinned ? 'currentColor' : 'none'} />
        {task.pinned ? 'Priority' : 'Star'}
      </button>

      <button
        type="button"
        className={`editor-prop-chip ${task.daily ? 'sky' : ''}`}
        onClick={() => onUpdate({ daily: !task.daily })}
        title="Auto-resets unchecked every morning at midnight"
      >
        <Repeat size={10} />
        Daily
      </button>

      {!task.completed && (
        <button
          type="button"
          className={`editor-prop-chip ${isRunningThis ? 'mint' : ''}`}
          onClick={isRunningThis ? onPause : onFocus}
        >
          {isRunningThis ? <Pause size={10} /> : <Play size={10} />}
          {isRunningThis ? 'Focusing' : 'Focus'}
        </button>
      )}

      {task.totalSeconds > 0 && (
        <span className="editor-time-meta tabular">
          <Clock size={10} />
          {formatDurationCompact(task.totalSeconds)}
        </span>
      )}
    </div>
  );
}
