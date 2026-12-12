import type React from 'react';
import { ChevronDown, Maximize2, Minus, Pause, Pin, PinOff, Play, ShieldAlert } from 'lucide-react';
import type { TaskItem } from '../../../shared/types';
import { useFocused } from '../../context/FocusedContext';
import { formatClock } from '../../utils/format';
import { getTagColor } from '../../utils/tags';
import { getMiniProgressColor } from '../../utils/tasks';
import { CompletionCheck } from '../CompletionCheck';

export function MiniHeroTaskInfo({
  activeTask,
  locked,
}: {
  activeTask: TaskItem | null;
  locked: boolean;
}) {
  return (
    <div className="mini-hero-text">
      <div className="mini-hero-title" title={activeTask?.title ?? 'General focus'}>
        <span className="task-name-wrap">{activeTask ? activeTask.title : 'General focus'}</span>
      </div>

      <div className="mini-hero-sub">
        {activeTask?.tag && (
          <span className="project-dot-label mini-tag-label">
            <span className="p-dot" style={{ background: getTagColor(activeTask.tag) }} />
            <span className="tag-text" title={activeTask.tag}>
              {activeTask.tag}
            </span>
          </span>
        )}

        {locked && (
          <span className="mini-lock-badge">
            <ShieldAlert size={9} />
            Locked
          </span>
        )}
      </div>
    </div>
  );
}

interface MiniHeroControlsProps {
  alwaysOnTop: boolean;
  running: boolean;
  remainingSeconds: number;
  upNextCount: number;
  drawerOpen: boolean;
  openUp: boolean;
  onTogglePin: () => Promise<void>;
  onExpand: () => void;
  onHideToTray: () => Promise<void>;
  onToggleTimer: () => Promise<void>;
  onToggleDrawer: () => void;
}

function MiniHeroControls({
  alwaysOnTop,
  running,
  remainingSeconds,
  upNextCount,
  drawerOpen,
  openUp,
  onTogglePin,
  onExpand,
  onHideToTray,
  onToggleTimer,
  onToggleDrawer,
}: MiniHeroControlsProps) {
  return (
    <div className="mini-hero-right" onDoubleClick={e => e.stopPropagation()}>
      <div className="mini-hover-win">
        <button
          type="button"
          className={`icon-btn mini-win-btn ${alwaysOnTop ? 'active' : ''}`}
          onClick={onTogglePin}
          title={alwaysOnTop ? 'Pinned on top' : 'Pin always on top'}
        >
          {alwaysOnTop ? <Pin size={11} /> : <PinOff size={11} />}
        </button>

        <button
          type="button"
          className="icon-btn mini-win-btn"
          onClick={onHideToTray}
          title="Hide to tray"
        >
          <Minus size={11} />
        </button>
      </div>

      <span className={`tabular mini-hero-clock ${running ? 'running' : ''}`}>
        {formatClock(remainingSeconds)}
      </span>

      <button
        type="button"
        className={`strip-play mini-play-btn ${running ? 'running' : ''}`}
        onClick={onToggleTimer}
        title={running ? 'Pause timer' : 'Start focus'}
      >
        {running ? <Pause size={11} /> : <Play size={11} className="icon-play-nudge" />}
      </button>

      {upNextCount > 0 && (
        <button
          type="button"
          className={`mini-collapse-btn ${openUp ? 'open-up' : ''} ${drawerOpen ? 'open' : ''}`}
          onClick={onToggleDrawer}
          title={drawerOpen ? 'Hide up-next list' : `Show ${String(upNextCount)} up-next tasks`}
        >
          <span className="tabular">{upNextCount}</span>
          <ChevronDown size={12} className="mini-chevron" />
        </button>
      )}

      <button
        type="button"
        className="icon-btn mini-expand-btn"
        onClick={onExpand}
        title="Expand full HUD"
      >
        <Maximize2 size={11} />
      </button>
    </div>
  );
}

interface MiniHeroBarProps {
  activeTask: TaskItem | null;
  activeCompleting: boolean;
  upNextCount: number;
  drawerOpen: boolean;
  openUp: boolean;
  remainingSeconds: number;
  progressPct: number;
  onCompleteActive: (task: TaskItem) => void;
  onExpand: () => void;
  onToggleTimer: () => Promise<void>;
  onToggleDrawer: () => void;
}

export function MiniHeroBar({
  activeTask,
  activeCompleting,
  upNextCount,
  drawerOpen,
  openUp,
  remainingSeconds,
  progressPct,
  onCompleteActive,
  onExpand,
  onToggleTimer,
  onToggleDrawer,
}: MiniHeroBarProps) {
  const { state, actions } = useFocused();
  const locked = state.lockdown.active;
  const running = state.timer.running;

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (
      e.target instanceof Element &&
      e.target.closest('button, .mini-hero-right, .mini-check-slot')
    ) {
      return;
    }

    onExpand();
  };

  return (
    <div
      className={`mini-hero ${activeCompleting ? 'completing' : ''}`}
      onDoubleClick={handleDoubleClick}
    >
      <div className="mini-hero-left">
        {activeTask && (
          <div className="mini-check-slot">
            <CompletionCheck
              completing={activeCompleting}
              title="Complete active task"
              onClick={() => onCompleteActive(activeTask)}
            />
          </div>
        )}

        <MiniHeroTaskInfo activeTask={activeTask} locked={locked} />
      </div>

      <MiniHeroControls
        alwaysOnTop={state.settings.alwaysOnTop}
        running={running}
        remainingSeconds={remainingSeconds}
        upNextCount={upNextCount}
        drawerOpen={drawerOpen}
        openUp={openUp}
        onTogglePin={() => actions.updateSettings({ alwaysOnTop: !state.settings.alwaysOnTop })}
        onExpand={onExpand}
        onHideToTray={actions.minimizeToTray}
        onToggleTimer={onToggleTimer}
        onToggleDrawer={onToggleDrawer}
      />

      <div className="razor-progress">
        <div
          className="razor-progress-fill"
          style={{
            width: `${String(progressPct)}%`,
            background: getMiniProgressColor(locked, running),
          }}
        />
      </div>
    </div>
  );
}
