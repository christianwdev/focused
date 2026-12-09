import React from 'react';
import { Flame, Pause, Play, RotateCcw, Shield, Square } from 'lucide-react';
import type { AppState, TimerState } from '../../shared/types';
import {
  computeStreak,
  formatClock,
  formatDurationCompact,
  formatTimeOfDay,
  getTodayKey,
} from '../utils/format';

interface FocusViewProps {
  state: AppState;
  onStart: () => Promise<void>;
  onPause: () => Promise<void>;
  onStopAndLog: () => Promise<void>;
  onReset: () => Promise<void>;
  onConfig: (
    patch: Partial<Pick<TimerState, 'mode' | 'activeTaskId' | 'targetSeconds' | 'autoLockGuard'>>,
  ) => Promise<void>;
}

const SPRINT_PRESETS = [25, 45, 60, 90];

export const FocusView: React.FC<FocusViewProps> = ({
  state,
  onStart,
  onPause,
  onStopAndLog,
  onReset,
  onConfig,
}) => {
  const { timer } = state;
  const todayKey = getTodayKey();
  const today = state.dailyStats[todayKey] ?? {
    date: todayKey,
    workedSeconds: 0,
    sessionsCount: 0,
    blockedAttempts: 0,
    tasksCompleted: 0,
  };

  const streak = computeStreak(state.dailyStats);

  const displaySeconds =
    timer.mode === 'focus'
      ? Math.max(0, timer.targetSeconds - timer.elapsedSeconds)
      : timer.elapsedSeconds;

  const progressFraction =
    timer.mode === 'focus' && timer.targetSeconds > 0
      ? Math.min(1, timer.elapsedSeconds / timer.targetSeconds)
      : (timer.elapsedSeconds % 3600) / 3600;

  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressFraction);

  const openTasks = state.tasks.filter(t => !t.completed);
  const trackedTasks = state.tasks
    .filter(t => t.totalSeconds > 0)
    .toSorted((a, b) => b.totalSeconds - a.totalSeconds)
    .slice(0, 6);

  // Build last 7 calendar days for the work output bar chart
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = getTodayKey(d);
    const secs = state.dailyStats[key]?.workedSeconds ?? 0;
    const label = i === 6 ? 'Today' : d.toLocaleDateString([], { weekday: 'short' });
    return { key, label, secs, isToday: i === 6 };
  });
  const total7dSeconds = last7Days.reduce((acc, d) => acc + d.secs, 0);
  const goalSeconds = Math.max(60, state.settings.dailyGoalMinutes * 60);
  const maxBarSeconds = Math.max(goalSeconds, ...last7Days.map(d => d.secs), 1800);
  const goalLinePct = Math.min(100, (goalSeconds / maxBarSeconds) * 100);

  return (
    <>
      <div className={`focus-hero ${timer.running ? 'running' : ''}`}>
        <div className="segmented-pill">
          <button
            className={`seg-opt ${timer.mode === 'focus' ? 'active' : ''}`}
            onClick={() => void onConfig({ mode: 'focus' })}
          >
            Sprint
          </button>
          <button
            className={`seg-opt ${timer.mode === 'stopwatch' ? 'active' : ''}`}
            onClick={() => void onConfig({ mode: 'stopwatch' })}
          >
            Stopwatch
          </button>
        </div>

        <div className="ring-box">
          {timer.running && <div className="ring-halo" />}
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
              stroke={timer.running ? '#2dd4a0' : 'rgba(255,255,255,0.35)'}
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 0.35s ease, stroke 0.2s ease' }}
            />
          </svg>
          <div className="ring-inner">
            <span className={`ring-time tabular ${timer.running ? 'running' : ''}`}>
              {formatClock(displaySeconds)}
            </span>
            <span className="ring-caption">
              {timer.running
                ? 'Locked in'
                : timer.mode === 'focus'
                  ? 'Focus sprint'
                  : 'Open session'}
            </span>
          </div>
        </div>

        {timer.mode === 'focus' && (
          <div style={{ display: 'flex', gap: 5 }}>
            {SPRINT_PRESETS.map(mins => (
              <button
                key={mins}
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
            className={`toggle ${timer.autoLockGuard ? 'on' : ''}`}
            onClick={() => void onConfig({ autoLockGuard: !timer.autoLockGuard })}
          />
        </div>

        <div style={{ display: 'flex', gap: 7, width: '100%' }}>
          {timer.running ? (
            <button className="btn" style={{ flex: 1, height: 36 }} onClick={() => void onPause()}>
              <Pause size={13} />
              Pause
            </button>
          ) : (
            <button
              className="btn btn-primary"
              style={{ flex: 1, height: 36 }}
              onClick={() => void onStart()}
            >
              <Play size={13} />
              {timer.elapsedSeconds > 0 ? 'Resume' : 'Start Focus'}
            </button>
          )}
          <button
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

      {/* Unified 4-Metric Hairline Strip */}
      <div className="metrics-strip">
        <div className="metric-cell">
          <span className="metric-val tabular">{formatDurationCompact(today.workedSeconds)}</span>
          <span className="metric-lbl">Today</span>
        </div>
        <div className="metric-cell">
          <span
            className="metric-val tabular"
            style={{ display: 'flex', alignItems: 'center', gap: 3 }}
          >
            <Flame size={12} color={streak > 0 ? '#f5a524' : '#555b68'} />
            {streak}d
          </span>
          <span className="metric-lbl">Streak</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val tabular">{today.sessionsCount}</span>
          <span className="metric-lbl">Sessions</span>
        </div>
        <div className="metric-cell">
          <span
            className="metric-val tabular"
            style={{ color: today.blockedAttempts > 0 ? '#fb7185' : undefined }}
          >
            {today.blockedAttempts}
          </span>
          <span className="metric-lbl">Blocked</span>
        </div>
      </div>

      {/* Sleek 7-Day Work Chart */}
      <div className="surface-card week-chart-card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: '#9ca3af' }}>Last 7 days</span>
          <span className="tabular muted" style={{ fontSize: 11 }}>
            {formatDurationCompact(total7dSeconds)} total
          </span>
        </div>

        <div className="week-chart-area">
          <div
            className="week-goal-line"
            style={{ bottom: `${goalLinePct}%` }}
            title={`Daily goal: ${Math.round((state.settings.dailyGoalMinutes / 60) * 10) / 10}h`}
          />
          <div className="week-bars">
            {last7Days.map(day => {
              const heightPct = day.secs > 0 ? Math.max(6, (day.secs / maxBarSeconds) * 100) : 0;
              const hitGoal = day.secs >= goalSeconds;
              return (
                <div
                  key={day.key}
                  className="week-bar-col"
                  title={`${day.label} (${day.key}): ${formatDurationCompact(day.secs)}`}
                >
                  <div className="week-bar-track">
                    {heightPct > 0 && (
                      <div
                        className={`week-bar-fill ${day.isToday ? 'today' : ''} ${
                          hitGoal ? 'hit-goal' : ''
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    )}
                  </div>
                  <span className={`week-bar-day ${day.isToday ? 'today' : ''}`}>
                    {day.isToday ? 'Now' : day.label.slice(0, 2)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {trackedTasks.length > 0 && (
        <>
          <div className="section-label">
            <span>Time by task</span>
          </div>
          <div className="surface-group">
            {trackedTasks.map(t => (
              <div key={t.id} className="list-line">
                <span
                  style={{
                    fontSize: 12.5,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {t.title}
                </span>
                <span
                  className="tabular"
                  style={{ fontSize: 11.5, color: '#2dd4a0', flexShrink: 0 }}
                >
                  {formatDurationCompact(t.totalSeconds)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="section-label">
        <span>Recent sessions</span>
        <span className="tabular">{state.sessions.length}</span>
      </div>
      <div className="surface-group">
        {state.sessions.length === 0 ? (
          <div className="empty-state" style={{ padding: '16px 12px' }}>
            Start a session to track your deep work log.
          </div>
        ) : (
          state.sessions.slice(0, 6).map(s => (
            <div key={s.id} className="list-line">
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {s.taskTitle}
                </div>
                <div className="muted" style={{ fontSize: 10.5 }}>
                  {formatTimeOfDay(s.startedAt)} – {formatTimeOfDay(s.endedAt)}
                </div>
              </div>
              <span className="tabular" style={{ fontSize: 12, fontWeight: 600, flexShrink: 0 }}>
                {formatDurationCompact(s.durationSeconds)}
              </span>
            </div>
          ))
        )}
      </div>
    </>
  );
};
