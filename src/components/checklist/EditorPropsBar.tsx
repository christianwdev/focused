import { useState } from 'react';
import { repeatLabel, repeatMask, WEEK } from '../../utils/tasks';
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
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const days = repeatMask(task);
  const schedule = repeatLabel(days);

  return (
    <>
      <div className="editor-props-row">
        <button
          type="button"
          className={`editor-prop-chip ${task.tag ? 'has-val' : ''}`}
          onClick={e => onToggleTagPicker(e.currentTarget.getBoundingClientRect())}
        >
          {task.tag ? (
            <>
              <span className="p-dot" style={{ background: getTagColor(task.tag) }} />
              <span className="tag-text" title={task.tag}>
                {task.tag}
              </span>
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
          className={`editor-prop-chip ${days ? 'sky' : ''}`}
          onClick={() => setScheduleOpen(open => !open)}
          aria-expanded={scheduleOpen}
          title={schedule || 'Repeat schedule'}
          aria-label="Repeat schedule"
        >
          <Repeat size={10} />
          {schedule.length > 12 ? 'Custom' : schedule || 'Repeat'}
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
      {scheduleOpen && (
        <div className="repeat-schedule">
          <div className="repeat-presets">
            {[0, 127, 31, 96].map(mask => (
              <button
                key={mask}
                type="button"
                aria-pressed={mask === days}
                onClick={() => onUpdate({ repeatDays: mask })}
              >
                {repeatLabel(mask) || 'Never'}
              </button>
            ))}
          </div>
          <div className="repeat-days">
            {WEEK.map((day, i) => (
              <button
                key={day}
                type="button"
                aria-pressed={Boolean(days & (1 << i))}
                onClick={() => onUpdate({ repeatDays: days ^ (1 << i) })}
              >
                {day}
              </button>
            ))}
          </div>
          <span className="muted">Task and steps reset at midnight on selected days.</span>
        </div>
      )}
    </>
  );
}
