import { ChevronDown, Maximize2, Pause, Play } from 'lucide-react';
import type { TaskItem } from '../../../shared/types';
import { formatClock } from '../../utils/format';
import { getMiniProgressColor } from '../../utils/tasks';
import { MiniHeroTaskInfo } from '../compact/MiniHeroBar';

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

export function MorphMiniPreview({
  activeTask,
  running,
  locked,
  ribbonClock,
  upNextCount,
  progressPct,
  visible,
  fromBottom,
}: MorphMiniPreviewProps) {
  const layerClass = `morph-layer morph-mini-layer ${visible ? 'is-visible' : 'is-hidden'} ${
    fromBottom ? 'from-bottom' : 'from-top'
  }`;

  return (
    <div className={layerClass}>
      <div className="mini-hero morph-mini-hero">
        <div className="mini-hero-left">
          {activeTask && (
            <div className="check-wrap morph-check-wrap">
              <span className="check-ring" />
            </div>
          )}

          <MiniHeroTaskInfo activeTask={activeTask} locked={false} />
        </div>

        <div className="mini-hero-right">
          <div className="mini-hover-win" />
          <span className={`tabular mini-hero-clock ${running ? 'running' : ''}`}>
            {formatClock(ribbonClock)}
          </span>
          <span className={`strip-play mini-play-btn ${running ? 'running' : ''}`}>
            {running ? <Pause size={11} /> : <Play size={11} className="icon-play-nudge" />}
          </span>
          {upNextCount > 0 && (
            <span className="mini-collapse-btn">
              <span className="tabular">{upNextCount}</span>
              <ChevronDown size={12} className="mini-chevron" />
            </span>
          )}
          <span className="icon-btn mini-expand-btn">
            <Maximize2 size={11} />
          </span>
        </div>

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
    </div>
  );
}
