import type React from 'react';
import { Pause, Play, RotateCcw, Shield, Square } from 'lucide-react';
import type { AppState, TimerConfigPatch } from '../../shared/types';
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

const FocusTimerRing: React.FC<FocusTimerRingProps> = ({
  running,
  mode,
  displaySeconds,
  progressFraction,
}) => {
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
          stroke={running ? '#2dd4a0' : 'rgba(255,255,255,0.35)'}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 0.35s ease, stroke 0.2s ease' }}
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
};

interface FocusViewProps {
  state: AppState;
  onStart: () => Promise<void>;
  onPause: () => Promise<void>;
  onStopAndLog: () => Promise<void>;
  onReset: () => Promise<void>;
  onConfig: (patch: TimerConfigPatch) => Promise<void>;
}

export const FocusView: React.FC<FocusViewProps> = ({
  state,
  onStart,
  onPause,
  onStopAndLog,
  onReset,
  onConfig,
}) => {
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
            onClick={() => void onConfig({ mode: 'focus' })}
          >
            Sprint
          </button>
          <button
            type="button"
            className={`seg-opt ${timer.mode === 'stopwatch' ? 'active' : ''}`}
            onClick={() => void onConfig({ mode: 'stopwatch' })}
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
          <div style={{ display: 'flex', gap: 5 }}>
            {SPRINT_PRESETS.map(mins => (
              <button
                key={mins}
                type="button"
                className={`chip ${timer.targetSeconds === mins * 60 ? 'active' : ''}`}
                onClick={() => void onConfig({ targetSeconds: mins * 60 })}
                disabled={timer.running}
              >
                {mins}m
              </button>
            ))}
          </div>
        )}

        <select
          className="select-input"
          style={{ width: '100%' }}
          value={timer.activeTaskId ?? ''}
          onChange={e => void onConfig({ activeTaskId: e.target.value || null })}
        >
          <option value="">General deep work</option>
          {openTasks.map(t => (
            <option key={t.id} value={t.id}>
              {t.tag ? `[${t.tag}] ` : ''}
              {t.title}
            </option>
          ))}
        </select>

        <div className="row-between" style={{ width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Shield size={13} color={timer.autoLockGuard ? '#2dd4a0' : '#555b68'} />
            <span style={{ fontSize: 12, color: '#a1a8b6' }}>
              Auto-block distractions while running
            </span>
          </div>
          <button
            type="button"
            className={`toggle ${timer.autoLockGuard ? 'on' : ''}`}
            onClick={() => void onConfig({ autoLockGuard: !timer.autoLockGuard })}
          />
        </div>

        <div style={{ display: 'flex', gap: 7, width: '100%' }}>
          {timer.running ? (
            <button
              type="button"
              className="btn"
              style={{ flex: 1, height: 36 }}
              onClick={() => void onPause()}
            >
              <Pause size={13} />
              Pause
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1, height: 36 }}
              onClick={() => void onStart()}
            >
              <Play size={13} />
              {timer.elapsedSeconds > 0 ? 'Resume' : 'Start Focus'}
            </button>
          )}
          <button
            type="button"
            className="btn"
            style={{ height: 36 }}
            onClick={() => void onStopAndLog()}
            disabled={timer.elapsedSeconds < 5}
            title="Finish and log session"
          >
            <Square size={12} />
            Log
          </button>
          <button
            type="button"
            className="btn"
            style={{ width: 36, height: 36, padding: 0 }}
            onClick={() => void onReset()}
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
};
