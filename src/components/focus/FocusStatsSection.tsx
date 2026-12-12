import { useState } from 'react';
import { Flame, Target } from 'lucide-react';
import type { AppState } from '../../../shared/types';
import {
  buildLast7Days,
  computeStreak,
  type DayWorkPoint,
  formatDurationCompact,
  formatTimeOfDay,
  getTodayKey,
} from '../../utils/format';

function WeekWorkChart({ days, goalMinutes }: { days: DayWorkPoint[]; goalMinutes: number }) {
  const total7dSeconds = days.reduce((acc, d) => acc + d.secs, 0);
  const goalSeconds = Math.max(60, goalMinutes * 60);
  const maxBarSeconds = Math.max(goalSeconds, ...days.map(d => d.secs), 1800);
  const goalLinePct = Math.min(100, (goalSeconds / maxBarSeconds) * 100);
  const goalHours = Math.round((goalMinutes / 60) * 10) / 10;

  return (
    <div className="surface-card week-chart-card">
      <div className="row-between week-chart-head">
        <span className="week-chart-title">Last 7 days</span>
        <span className="tabular muted week-chart-total">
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
}

interface FocusStatsSectionProps {
  state: AppState;
  onSelect: (id: string) => Promise<void>;
}

export function FocusStatsSection({ state, onSelect }: FocusStatsSectionProps) {
  const todayKey = getTodayKey();

  const today = state.dailyStats[todayKey] ?? {
    date: todayKey,
    workedSeconds: 0,
    sessionsCount: 0,
    blockedAttempts: 0,
    tasksCompleted: 0,
  };

  const streak = computeStreak(state.dailyStats);

  const [period, setPeriod] = useState<'Today' | 'All time'>('Today');
  const [expanded, setExpanded] = useState(false);

  const seconds = (task: AppState['tasks'][number]) =>
    period === 'Today' ? (task.todaySeconds ?? 0) : task.totalSeconds;

  const trackedTasks = state.tasks
    .filter(t => t.projectId === state.selectedProjectId)
    .filter(task => seconds(task) > 0)
    .toSorted((a, b) => seconds(b) - seconds(a));

  const peak = trackedTasks[0] ? seconds(trackedTasks[0]) : 1;

  const last7Days = buildLast7Days(state.dailyStats);

  return (
    <>
      <div className="metrics-strip">
        <div className="metric-cell">
          <span className="metric-val tabular">{formatDurationCompact(today.workedSeconds)}</span>
          <span className="metric-lbl">Today</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val tabular metric-streak-val">
            <Flame size={12} color={streak > 0 ? 'var(--amber)' : 'var(--text-muted)'} />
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
            className={`metric-val tabular ${today.blockedAttempts > 0 ? 'metric-val-alert' : ''}`}
          >
            {today.blockedAttempts}
          </span>
          <span className="metric-lbl">Blocked</span>
        </div>
      </div>

      <section className="surface-group task-breakdown">
        <div className="row-between breakdown-head">
          <strong>Time by task</strong>
          <div className="segmented-pill">
            {(['Today', 'All time'] as const).map(value => (
              <button
                type="button"
                key={value}
                className={period === value ? 'seg-opt active' : 'seg-opt'}
                aria-pressed={period === value}
                onClick={() => setPeriod(value)}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
        {trackedTasks.length === 0 && (
          <div className="empty-state session-empty">
            Choose a task and start the timer to see time here.
          </div>
        )}
        {trackedTasks.slice(0, expanded ? undefined : 5).map(task => (
          <button
            type="button"
            className="list-line breakdown-row"
            key={task.id}
            disabled={task.completed}
            title={task.completed ? task.title : 'Select ' + task.title}
            onClick={() => onSelect(task.id)}
          >
            {task.id === state.timer.activeTaskId && <Target size={13} color="var(--mint)" />}
            <span className="tracked-task-title">
              {task.title}
              <span
                className="task-time-bar"
                style={{ width: String((seconds(task) / peak) * 100) + '%' }}
              />
            </span>
            <span className="tabular tracked-task-time">
              {formatDurationCompact(seconds(task))}
            </span>
          </button>
        ))}
        {trackedTasks.length > 5 && (
          <button className="breakdown-more" type="button" onClick={() => setExpanded(v => !v)}>
            {expanded ? 'Show fewer' : 'Show all tasks'}
          </button>
        )}
      </section>
      <WeekWorkChart days={last7Days} goalMinutes={state.settings.dailyGoalMinutes} />

      <div className="section-label">
        <span>Recent sessions</span>
        <span className="tabular">{state.sessions.length}</span>
      </div>
      <div className="surface-group">
        {state.sessions.length === 0 ? (
          <div className="empty-state session-empty">
            Start a session to track your deep work log.
          </div>
        ) : (
          state.sessions.slice(0, 6).map(s => (
            <div key={s.id} className="list-line">
              <div className="session-info">
                <div className="session-title">{s.taskTitle}</div>
                <div className="muted session-time">
                  {formatTimeOfDay(s.startedAt)} – {formatTimeOfDay(s.endedAt)}
                </div>
              </div>
              <span className="tabular session-duration">
                {formatDurationCompact(s.durationSeconds)}
              </span>
            </div>
          ))
        )}
      </div>
    </>
  );
}
