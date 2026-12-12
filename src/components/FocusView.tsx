import { ChoiceMenu } from './ChoiceMenu';
import { getTagColor } from '../utils/tags';
import { ChevronDown, Pause, Play, RotateCcw, Shield, Square } from 'lucide-react';
import { useFocused } from '../context/FocusedContext';
import { formatClock, formatDurationCompact } from '../utils/format';
import { FocusStatsSection } from './focus/FocusStatsSection';

const SPRINT_PRESETS = [25, 45, 60, 90] as const;

function FocusPicker() {
  const { state, actions, openTasks } = useFocused();
  const selected = state.tasks.find(t => !t.completed && t.id === state.timer.activeTaskId);

  const tasks =
    selected && (selected.projectId ?? '') !== state.selectedProjectId
      ? [selected, ...openTasks]
      : openTasks;

  return (
    <ChoiceMenu
      label="Active focus task"
      className="focus-select-full"
      value={selected?.id ?? ''}
      options={[
        { id: '', label: 'General focus', icon: <span className="p-dot general-dot" /> },
        ...tasks.map(t => ({
          id: t.id,
          label: t.title,
          detail: t.projectId === state.selectedProjectId ? t.tag : 'Other project',
          icon: <span className="p-dot" style={{ background: getTagColor(t.tag) }} />,
        })),
      ]}
      onChange={id => actions.setTimerConfig({ activeTaskId: id || null })}
    >
      <span className="p-dot" style={{ background: getTagColor(selected?.tag ?? '') }} />
      <span className="tag-text">{selected?.title ?? 'General focus'}</span>
      <ChevronDown size={15} />
    </ChoiceMenu>
  );
}

export function FocusView() {
  const { state, actions } = useFocused();
  const { timer } = state;

  const displaySeconds =
    timer.mode === 'focus'
      ? Math.max(0, timer.targetSeconds - timer.elapsedSeconds)
      : timer.elapsedSeconds;

  const selected = state.tasks.find(task => !task.completed && task.id === timer.activeTaskId);
  const inSession = timer.running || timer.elapsedSeconds > 0;

  const progress =
    timer.mode === 'focus'
      ? Math.min(1, timer.elapsedSeconds / Math.max(1, timer.targetSeconds))
      : 0;

  return (
    <>
      <div className={`focus-hero ${timer.running ? 'running' : ''}`}>
        <div className="row-between focus-owner">
          <span>Tracking time for</span>
          {selected && (
            <span className="tabular">
              {formatDurationCompact(selected.todaySeconds ?? 0)} today &middot;{' '}
              {formatDurationCompact(selected.totalSeconds)} total
            </span>
          )}
        </div>
        <FocusPicker />
        {inSession && <span className="muted">Switching tasks ends the current session.</span>}
        <div className="segmented-pill">
          <button
            type="button"
            className={`seg-opt ${timer.mode === 'focus' ? 'active' : ''}`}
            aria-pressed={timer.mode === 'focus'}
            disabled={inSession}
            onClick={() => actions.setTimerConfig({ mode: 'focus' })}
          >
            Sprint
          </button>
          <button
            type="button"
            className={`seg-opt ${timer.mode === 'stopwatch' ? 'active' : ''}`}
            aria-pressed={timer.mode === 'stopwatch'}
            disabled={inSession}
            onClick={() => actions.setTimerConfig({ mode: 'stopwatch' })}
          >
            Stopwatch
          </button>
        </div>

        <div className="focus-time tabular">{formatClock(displaySeconds)}</div>
        {timer.mode === 'focus' && (
          <div className="focus-progress">
            <span style={{ width: String(progress * 100) + '%' }} />
          </div>
        )}

        {timer.mode === 'focus' && (
          <div className="focus-preset-row">
            {SPRINT_PRESETS.map(mins => (
              <button
                key={mins}
                type="button"
                className={`chip ${timer.targetSeconds === mins * 60 ? 'active' : ''}`}
                onClick={() => actions.setTimerConfig({ targetSeconds: mins * 60 })}
                disabled={inSession}
              >
                {mins}m
              </button>
            ))}
          </div>
        )}

        <div className="row-between focus-autolock-row">
          <div className="focus-autolock-label">
            <Shield size={13} color={timer.autoLockGuard ? 'var(--mint)' : 'var(--text-muted)'} />
            <span className="focus-autolock-text">Use Guard during sessions</span>
          </div>
          <button
            type="button"
            aria-pressed={timer.autoLockGuard}
            disabled={state.lockdown.active && state.lockdown.strictMode && timer.autoLockGuard}
            aria-label="Use Guard during sessions"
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
            Finish
          </button>
          <button
            type="button"
            className="btn focus-btn-icon"
            onClick={actions.resetTimer}
            disabled={timer.elapsedSeconds === 0 && !timer.running}
            title="Reset timer and keep tracked time"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </div>

      <FocusStatsSection
        state={state}
        onSelect={activeTaskId => actions.setTimerConfig({ activeTaskId })}
      />
    </>
  );
}
