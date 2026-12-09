import type React from 'react';
import { useEffect, useRef } from 'react';
import { Check, ChevronDown, Pause, Play } from 'lucide-react';
import type { TaskItem } from '../../../shared/types';
import { formatClock, formatDurationCompact } from '../../utils/format';
import { getTagColor } from '../../utils/tags';

interface FocusStripProps {
  openTasks: TaskItem[];
  activeTask: TaskItem | null;
  running: boolean;
  ribbonClock: number;
  workedSecondsToday: number;
  dailyGoalMinutes: number;
  goalPct: number;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onSelectTask: (taskId: string) => Promise<void>;
  onToggleTimer: () => Promise<void>;
}

export const FocusStrip: React.FC<FocusStripProps> = ({
  openTasks,
  activeTask,
  running,
  ribbonClock,
  workedSecondsToday,
  dailyGoalMinutes,
  goalPct,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onSelectTask,
  onToggleTimer,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && e.target instanceof Node && !menuRef.current.contains(e.target)) {
        onCloseMenu();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMenu();
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen, onCloseMenu]);

  const goalHours = Math.round((dailyGoalMinutes / 60) * 10) / 10;

  return (
    <div className="focus-strip-wrap" ref={menuRef}>
      <div className={`focus-strip ${running ? 'running' : ''}`}>
        <button
          type="button"
          className="focus-strip-left focus-strip-trigger"
          onClick={onToggleMenu}
          title="Click to switch active task"
        >
          <div className="focus-strip-title-row">
            <span className="focus-strip-title">
              {activeTask ? activeTask.title : 'All tasks done'}
            </span>
            <ChevronDown size={12} className={`focus-strip-caret ${menuOpen ? 'open' : ''}`} />
          </div>
          <div className="focus-strip-meta">
            {activeTask?.tag && (
              <span className="project-dot-label" style={{ fontSize: 10.5 }}>
                <span className="p-dot" style={{ background: getTagColor(activeTask.tag) }} />
                {activeTask.tag}
              </span>
            )}
            <span className="tabular" style={{ fontSize: 10.5 }}>
              {formatDurationCompact(workedSecondsToday)} / {goalHours}h today
            </span>
          </div>
        </button>

        <div className="focus-strip-right">
          <span className={`strip-clock tabular ${running ? 'running' : ''}`}>
            {formatClock(ribbonClock)}
          </span>
          <button
            type="button"
            className={`strip-play ${running ? 'running' : ''}`}
            onClick={() => void onToggleTimer()}
            title={running ? 'Pause timer' : 'Start working'}
          >
            {running ? <Pause size={12} /> : <Play size={12} style={{ marginLeft: 1 }} />}
          </button>
        </div>

        <div className="razor-progress">
          <div className="razor-progress-fill" style={{ width: `${String(goalPct)}%` }} />
        </div>
      </div>

      {menuOpen && (
        <div className="focus-switcher-popover">
          <div className="ac-hint">
            <span>Switch active task</span>
            <span>Click to focus</span>
          </div>
          {openTasks.map(task => {
            const isCurrent = activeTask?.id === task.id;
            const dotColor = task.tag ? getTagColor(task.tag) : 'rgba(255,255,255,0.25)';

            return (
              <button
                key={task.id}
                type="button"
                className={`picker-option ${isCurrent ? 'selected' : ''}`}
                onClick={() => {
                  onCloseMenu();
                  void onSelectTask(task.id);
                }}
              >
                <span className="p-dot" style={{ background: dotColor }} />
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {task.title}
                </span>
                {isCurrent && <Check size={11} color="#2dd4a0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
