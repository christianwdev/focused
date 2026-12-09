import type React from 'react';
import { ChevronDown, Maximize2, Minus, Pause, Pin, PinOff, Play, ShieldAlert } from 'lucide-react';
import type { TaskItem } from '../../../shared/types';
import { formatClock } from '../../utils/format';
import { getTagColor } from '../../utils/tags';
import { CompletionCheck } from '../CompletionCheck';

interface MiniHeroBarProps {
  activeTask: TaskItem | null;
  activeCompleting: boolean;
  upNextCount: number;
  drawerOpen: boolean;
  alwaysOnTop: boolean;
  locked: boolean;
  running: boolean;
  remainingSeconds: number;
  progressPct: number;
  onCompleteActive: (task: TaskItem) => void;
  onTogglePin: () => Promise<void>;
  onExpand: () => void;
  onHideToTray: () => Promise<void>;
  onToggleTimer: () => Promise<void>;
  onToggleDrawer: () => void;
}

function progressBarColor(locked: boolean, running: boolean): string {
  if (locked) return '#f43f5e';

  if (running) return '#2dd4a0';

  return 'rgba(255,255,255,0.24)';
}

interface MiniHeroControlsProps {
  alwaysOnTop: boolean;
  running: boolean;
  remainingSeconds: number;
  upNextCount: number;
  drawerOpen: boolean;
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
  onTogglePin,
  onExpand,
  onHideToTray,
  onToggleTimer,
  onToggleDrawer,
}: MiniHeroControlsProps) {
  return (
    <div className="mini-hero-right">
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
          onClick={onExpand}
          title="Expand full HUD"
        >
          <Maximize2 size={11} />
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
        className={`strip-play ${running ? 'running' : ''}`}
        style={{ width: 25, height: 25 }}
        onClick={onToggleTimer}
        title={running ? 'Pause timer' : 'Start focus'}
      >
        {running ? <Pause size={11} /> : <Play size={11} style={{ marginLeft: 1 }} />}
      </button>

      {upNextCount > 0 && (
        <button
          type="button"
          className={`mini-collapse-btn ${drawerOpen ? 'open' : ''}`}
          onClick={onToggleDrawer}
          title={drawerOpen ? 'Hide up-next list' : `Show ${String(upNextCount)} up-next tasks`}
        >
          {!drawerOpen && <span className="tabular">{upNextCount}</span>}
          <ChevronDown size={12} className="mini-chevron" />
        </button>
      )}
    </div>
  );
}

export function MiniHeroBar({
  activeTask,
  activeCompleting,
  upNextCount,
  drawerOpen,
  alwaysOnTop,
  locked,
  running,
  remainingSeconds,
  progressPct,
  onCompleteActive,
  onTogglePin,
  onExpand,
  onHideToTray,
  onToggleTimer,
  onToggleDrawer,
}: MiniHeroBarProps) {
  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLElement && e.target.closest('button')) return;
    onExpand();
  };

  return (
    <div
      className={`mini-hero ${activeCompleting ? 'completing' : ''}`}
      onDoubleClick={handleDoubleClick}
    >
      <div className="mini-hero-left">
        {activeTask && (
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <CompletionCheck
              completing={activeCompleting}
              title="Complete active task"
              onClick={() => onCompleteActive(activeTask)}
            />
          </div>
        )}

        <div className="mini-hero-text">
          <div className="mini-hero-title" title={activeTask?.title ?? 'All tasks done'}>
            <span className="task-name-wrap">
              {activeTask ? activeTask.title : 'All tasks complete'}
            </span>
          </div>

          <div className="mini-hero-sub">
            {activeTask?.tag && (
              <span className="project-dot-label" style={{ fontSize: 10 }}>
                <span className="p-dot" style={{ background: getTagColor(activeTask.tag) }} />
                {activeTask.tag}
              </span>
            )}

            {locked && (
              <span
                style={{
                  color: '#fb7185',
                  fontSize: 10,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                }}
              >
                <ShieldAlert size={9} />
                Locked
              </span>
            )}
          </div>
        </div>
      </div>

      <MiniHeroControls
        alwaysOnTop={alwaysOnTop}
        running={running}
        remainingSeconds={remainingSeconds}
        upNextCount={upNextCount}
        drawerOpen={drawerOpen}
        onTogglePin={onTogglePin}
        onExpand={onExpand}
        onHideToTray={onHideToTray}
        onToggleTimer={onToggleTimer}
        onToggleDrawer={onToggleDrawer}
      />

      <div className="razor-progress">
        <div
          className="razor-progress-fill"
          style={{
            width: `${String(progressPct)}%`,
            background: progressBarColor(locked, running),
          }}
        />
      </div>
    </div>
  );
}
