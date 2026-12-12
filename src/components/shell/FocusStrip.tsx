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
  onSelectTask: (taskId: string | null) => Promise<void>;
  onToggleTimer: () => Promise<void>;
}

function useFocusMenu(menuOpen: boolean, onCloseMenu: () => void) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return undefined;

    const onDown = (e: MouseEvent) => {
      if (menuRef.current && e.target instanceof Node && !menuRef.current.contains(e.target)) {
        onCloseMenu();
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseMenu();
        trigger.current?.focus();

        return;
      }

      if (
        !menuRef.current?.contains(document.activeElement) ||
        !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)
      )
        return;

      const items = Array.from(
        menuRef.current.querySelectorAll<HTMLButtonElement>('.picker-option'),
      );

      e.preventDefault();
      const current = items.findIndex(el => el === document.activeElement);
      let index = current + (e.key === 'ArrowUp' ? -1 : 1);

      if (e.key === 'Home') index = 0;

      if (e.key === 'End' || (e.key === 'ArrowUp' && current < 0)) index = items.length - 1;
      items[(index + items.length) % items.length]?.focus();
    };

    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);

    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen, onCloseMenu]);

  return { trigger, menuRef };
}

export function FocusStrip({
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
}: FocusStripProps) {
  const { trigger, menuRef } = useFocusMenu(menuOpen, onCloseMenu);
  const goalHours = Math.round((dailyGoalMinutes / 60) * 10) / 10;

  return (
    <div
      className="focus-strip-wrap"
      ref={menuRef}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) onCloseMenu();
      }}
    >
      <div className={`focus-strip ${running ? 'running' : ''}`}>
        <button
          type="button"
          className="focus-strip-left focus-strip-trigger"
          ref={trigger}
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? 'focus-options' : undefined}
          onKeyDown={e => {
            if (!menuOpen && e.key === 'ArrowDown') {
              e.preventDefault();
              onToggleMenu();

              requestAnimationFrame(() =>
                menuRef.current
                  ?.querySelector<HTMLButtonElement>('.picker-option.selected')
                  ?.focus(),
              );
            }
          }}
          onClick={onToggleMenu}
          title="Click to switch active task"
        >
          <div className="focus-strip-title-row">
            <span className="focus-strip-title">
              {activeTask ? activeTask.title : 'General focus'}
            </span>
            <ChevronDown size={12} className={`focus-strip-caret ${menuOpen ? 'open' : ''}`} />
          </div>
          <div className="focus-strip-meta">
            {activeTask?.tag && (
              <span className="project-dot-label focus-strip-tag">
                <span className="p-dot" style={{ background: getTagColor(activeTask.tag) }} />
                <span className="tag-text" title={activeTask.tag}>
                  {activeTask.tag}
                </span>
              </span>
            )}
            <span className="tabular focus-strip-goal">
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
            onClick={onToggleTimer}
            title={running ? 'Pause timer' : 'Start working'}
          >
            {running ? <Pause size={12} /> : <Play size={12} className="icon-play-nudge" />}
          </button>
        </div>

        <div className="razor-progress">
          <div className="razor-progress-fill" style={{ width: `${String(goalPct)}%` }} />
        </div>
      </div>

      {menuOpen && (
        <div id="focus-options" className="focus-switcher-popover">
          <div className="ac-hint">
            <span>Switch active task</span>
            <span>{openTasks.length} open</span>
          </div>
          <button
            type="button"
            aria-pressed={!activeTask}
            className={activeTask ? 'picker-option' : 'picker-option selected'}
            onClick={() => {
              onCloseMenu();
              trigger.current?.focus();

              return onSelectTask(null);
            }}
          >
            <span className="p-dot" />
            <span className="focus-switcher-title">General focus</span>
            {!activeTask && <Check size={11} />}
          </button>
          {openTasks.map(task => {
            const isCurrent = activeTask?.id === task.id;
            const dotColor = task.tag ? getTagColor(task.tag) : 'rgba(255,255,255,0.25)';

            return (
              <button
                key={task.id}
                aria-pressed={isCurrent}
                title={task.title}
                type="button"
                className={`picker-option ${isCurrent ? 'selected' : ''}`}
                onClick={() => {
                  onCloseMenu();

                  trigger.current?.focus();

                  return onSelectTask(task.id);
                }}
              >
                <span className="p-dot" style={{ background: dotColor }} />
                <span className="focus-switcher-title">{task.title}</span>
                {task.tag && <span className="switcher-tag">{task.tag}</span>}
                {isCurrent && <Check size={11} color="var(--mint)" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
