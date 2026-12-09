import type React from 'react';
import { Flame } from 'lucide-react';
import type { AppState } from '../../../shared/types';
import {
  computeStreak,
  formatDurationCompact,
  formatTimeOfDay,
  getTodayKey,
} from '../../utils/format';

interface DayPoint {
  key: string;
  label: string;
  secs: number;
  isToday: boolean;
}

const WeekWorkChart: React.FC<{ days: DayPoint[]; goalMinutes: number }> = ({
  days,
  goalMinutes,
}) => {
  const total7dSeconds = days.reduce((acc, d) => acc + d.secs, 0);
  const goalSeconds = Math.max(60, goalMinutes * 60);
  const maxBarSeconds = Math.max(goalSeconds, ...days.map(d => d.secs), 1800);
  const goalLinePct = Math.min(100, (goalSeconds / maxBarSeconds) * 100);
  const goalHours = Math.round((goalMinutes / 60) * 10) / 10;

  return (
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
          style={{ bottom: `${String(goalLinePct)}%` }}
          title={`Daily goal: ${String(goalHours)}h`}
        />
        <div className="week-bars">
          {days.map(day => {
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
                      style={{ height: `${String(heightPct)}%` }}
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
  );
};

interface FocusStatsSectionProps {
  state: AppState;
}

export const FocusStatsSection: React.FC<FocusStatsSectionProps> = ({ state }) => {
  const todayKey = getTodayKey();
  const today = state.dailyStats[todayKey] ?? {
    date: todayKey,
    workedSeconds: 0,
    sessionsCount: 0,
    blockedAttempts: 0,
    tasksCompleted: 0,
  };

  const streak = computeStreak(state.dailyStats);
  const trackedTasks = state.tasks
    .filter(t => t.totalSeconds > 0)
    .toSorted((a, b) => b.totalSeconds - a.totalSeconds)
    .slice(0, 6);

  const last7Days: DayPoint[] = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = getTodayKey(d);
    const secs = state.dailyStats[key]?.workedSeconds ?? 0;
    const label = i === 6 ? 'Today' : d.toLocaleDateString([], { weekday: 'short' });
    return { key, label, secs, isToday: i === 6 };
  });

  return (
    <>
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

      <WeekWorkChart days={last7Days} goalMinutes={state.settings.dailyGoalMinutes} />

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
