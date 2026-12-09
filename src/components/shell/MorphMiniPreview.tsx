import type React from 'react';
import { ChevronDown, Pause, Play } from 'lucide-react';
import type { TaskItem } from '../../../shared/types';
import { formatClock } from '../../utils/format';
import { getTagColor } from '../../utils/tags';

interface MorphMiniPreviewProps {
  activeTask: TaskItem | null;
  running: boolean;
  locked: boolean;
  ribbonClock: number;
  upNextCount: number;
  progressPct: number;
  visible: boolean;
  fromBottom: boolean;
}

function getBarColor(locked: boolean, running: boolean): string {
  if (locked) return '#f43f5e';
  if (running) return '#2dd4a0';
  return 'rgba(255,255,255,0.24)';
}

export const MorphMiniPreview: React.FC<MorphMiniPreviewProps> = ({
  activeTask,
  running,
  locked,
  ribbonClock,
  upNextCount,
  progressPct,
  visible,
  fromBottom,
}) => {
  const layerClass = `morph-layer morph-mini-layer ${visible ? 'is-visible' : 'is-hidden'} ${
    fromBottom ? 'from-bottom' : 'from-top'
  }`;

  return (
    <div className={layerClass}>
      <div className="mini-hero" style={{ width: 334 }}>
        <div className="mini-hero-left">
          {activeTask && (
            <div className="check-wrap" style={{ marginTop: 0 }}>
              <span className="check-ring" />
            </div>
          )}
          <div className="mini-hero-text">
            <div className="mini-hero-title">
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
            </div>
          </div>
        </div>

        <div className="mini-hero-right">
          <div className="mini-hover-win" />
          <span className={`tabular mini-hero-clock ${running ? 'running' : ''}`}>
            {formatClock(ribbonClock)}
          </span>
          <span
            className={`strip-play ${running ? 'running' : ''}`}
            style={{ width: 25, height: 25 }}
          >
            {running ? <Pause size={11} /> : <Play size={11} style={{ marginLeft: 1 }} />}
          </span>
          {upNextCount > 0 && (
            <span className="mini-collapse-btn">
              <span className="tabular">{upNextCount}</span>
              <ChevronDown size={12} className="mini-chevron" />
            </span>
          )}
        </div>

        <div className="razor-progress">
          <div
            className="razor-progress-fill"
            style={{
              width: `${String(progressPct)}%`,
              background: getBarColor(locked, running),
            }}
          />
        </div>
      </div>
    </div>
  );
};
