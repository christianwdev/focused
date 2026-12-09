import { Pause, Play, RotateCcw, Shield, Square } from 'lucide-react';
import { useFocused } from '../context/FocusedContext';
import { formatClock } from '../utils/format';
import { FocusStatsSection } from './focus/FocusStatsSection';

const SPRINT_PRESETS = [25, 45, 60, 90] as const;

function getRingCaption(running: boolean, mode: 'focus' | 'stopwatch'): string {
  if (running) return 'Locked in';

  return mode === 'focus' ? 'Focus sprint' : 'Open session';
}

interface FocusTimerRingProps {
  running: boolean;
  mode: 'focus' | 'stopwatch';
  displaySeconds: number;
  progressFraction: number;
}

function FocusTimerRing({ running, mode, displaySeconds, progressFraction }: FocusTimerRingProps) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressFraction);

  return (
    <div className="ring-box">
      {running && <div className="ring-halo" />}
      <svg className="ring-svg" viewBox="0 0 164 164">
        <circle
          cx="82"
          cy="82"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="4.5"
        />
        <circle
          cx="82"
          cy="82"
          r={radius}
          fill="none"
          stroke={running ? 'var(--mint)' : 'rgba(255,255,255,0.35)'}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="ring-progress-circle"
        />
      </svg>
      <div className="ring-inner">
        <span className={`ring-time tabular ${running ? 'running' : ''}`}>
          {formatClock(displaySeconds)}
        </span>
        <span className="ring-caption">{getRingCaption(running, mode)}</span>
      </div>
    </div>
  );
}

export function FocusView() {
  const { state, actions } = useFocused();
  const { timer } = state;

  const displaySeconds =
    timer.mode === 'focus'
      ? Math.max(0, timer.targetSeconds - timer.elapsedSeconds)
      : timer.elapsedSeconds;

  const progressFraction =
    timer.mode === 'focus' && timer.targetSeconds > 0
      ? Math.min(1, timer.elapsedSeconds / timer.targetSeconds)
      : (timer.elapsedSeconds % 3600) / 3600;

  const openTasks = state.tasks.filter(t => !t.completed);

  return (
    <>
      <div className={`focus-hero ${timer.running ? 'running' : ''}`}>
        <div className="segmented-pill">
          <button
            type="button"
            className={`seg-opt ${timer.mode === 'focus' ? 'active' : ''}`}
            onClick={() => actions.setTimerConfig({ mode: 'focus' })}
          >
            Sprint
          </button>
          <button
            type="button"
            className={`seg-opt ${timer.mode === 'stopwatch' ? 'active' : ''}`}
            onClick={() => actions.setTimerConfig({ mode: 'stopwatch' })}
          >
            Stopwatch
          </button>
        </div>

        <FocusTimerRing
          running={timer.running}
          mode={timer.mode}
          displaySeconds={displaySeconds}
          progressFraction={progressFraction}
        />

        {timer.mode === 'focus' && (
          <div className="focus-preset-row">
            {SPRINT_PRESETS.map(mins => (
              <button
                key={mins}
                type="button"
                className={`chip ${timer.targetSeconds === mins * 60 ? 'active' : ''}`}
                onClick={() => actions.setTimerConfig({ targetSeconds: mins * 60 })}
                disabled={timer.running}
              >
                {mins}m
              </button>
            ))}
          </div>
        )}

        <select
          className="select-input focus-select-full"
          aria-label="Active focus task"
          value={timer.activeTaskId ?? ''}
          onChange={e => actions.setTimerConfig({ activeTaskId: e.target.value || null })}
        >
          <option value="">General deep work</option>
          {openTasks.map(t => (
            <option key={t.id} value={t.id}>
              {t.tag ? `[${t.tag}] ` : ''}
              {t.title}
            </option>
          ))}
        </select>

        <div className="row-between focus-autolock-row">
          <div className="focus-autolock-label">
            <Shield size={13} color={timer.autoLockGuard ? 'var(--mint)' : 'var(--text-muted)'} />
            <span className="focus-autolock-text">Auto-block distractions while running</span>
          </div>
          <button
            type="button"
            aria-label="Toggle auto-block distractions while running"
            className={`toggle ${timer.autoLockGuard ? 'on' : ''}`}
            onClick={() => actions.setTimerConfig({ autoLockGuard: !timer.autoLockGuard })}
          />
        </div>

        <div className="focus-controls-row">
          {timer.running ? (
            <button type="button" className="btn focus-btn-primary" onClick={actions.pauseTimer}>
              <Pause size={13} />
              Pause
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary focus-btn-primary"
              onClick={() => actions.startTimer()}
            >
              <Play size={13} />
              {timer.elapsedSeconds > 0 ? 'Resume' : 'Start Focus'}
            </button>
          )}
          <button
            type="button"
            className="btn focus-btn-action"
            onClick={actions.stopAndLogTimer}
            disabled={timer.elapsedSeconds < 5}
            title="Finish and log session"
          >
            <Square size={12} />
            Log
          </button>
          <button
            type="button"
            className="btn focus-btn-icon"
            onClick={actions.resetTimer}
            disabled={timer.elapsedSeconds === 0 && !timer.running}
            title="Reset timer"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </div>

      <FocusStatsSection state={state} />
    </>
  );
}
