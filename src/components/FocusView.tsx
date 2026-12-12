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

function TimerDial() {
  const {
    state: { timer },
  } = useFocused();

  const sprint = timer.mode === 'focus';

  const seconds = sprint
    ? Math.max(0, timer.targetSeconds - timer.elapsedSeconds)
    : timer.elapsedSeconds;

  const progress = sprint
    ? Math.min(1, timer.elapsedSeconds / Math.max(1, timer.targetSeconds))
    : (seconds % 60) / 60;

  const status = timer.elapsedSeconds > 0 ? 'Paused' : 'Ready';

  return (
    <div className="timer-dial" key={timer.mode}>
      <svg viewBox="0 0 220 174" fill="none" aria-hidden="true">
        <g transform="rotate(145 110 110)">
          <circle
            className="dial-rail"
            cx="110"
            cy="110"
            r="101"
            strokeWidth="5"
            strokeLinecap="round"
            pathLength="360"
            strokeDasharray="250 360"
          />
          <circle
            className="dial-progress"
            cx="110"
            cy="110"
            r="101"
            strokeWidth="5"
            strokeLinecap="round"
            pathLength="360"
            strokeDasharray={String(progress * 250) + ' 360'}
          />
          {Array.from({ length: 51 }, (_, i) => (
            <path
              key={i}
              d={i % 5 === 0 ? 'M 194 110 h 7' : 'M 198 110 h 3'}
              transform={'rotate(' + String(i * 5) + ' 110 110)'}
              stroke="currentColor"
              opacity={i % 5 === 0 ? 0.68 : 0.28}
            />
          ))}
          <circle
            cx="211"
            cy="110"
            r="4.5"
            fill="var(--mint)"
            transform={'rotate(' + String(progress * 250) + ' 110 110)'}
          />
        </g>
      </svg>
      <div className="dial-readout">
        <span className="dial-status">{timer.running ? 'In focus' : status}</span>
        <time className={seconds >= 3600 ? 'focus-time hours' : 'focus-time'}>
          {formatClock(seconds)}
        </time>
        <span>{sprint ? 'remaining' : 'elapsed'}</span>
      </div>
    </div>
  );
}

function SessionControls() {
  const {
    state: { timer },
    actions,
  } = useFocused();

  const inSession = timer.running || timer.elapsedSeconds > 0;

  return (
    <div className="session-controls">
      {inSession && (
        <button
          type="button"
          className="icon-btn"
          aria-label="Reset timer"
          title="Reset timer and keep tracked time"
          onClick={actions.resetTimer}
        >
          <RotateCcw size={16} />
        </button>
      )}
      <button
        type="button"
        className="btn btn-primary focus-start"
        onClick={timer.running ? actions.pauseTimer : () => actions.startTimer()}
      >
        {timer.running ? (
          <>
            <Pause size={14} fill="currentColor" />
            Pause
          </>
        ) : (
          <>
            <Play size={14} fill="currentColor" />
            {inSession ? 'Resume' : 'Start focus'}
          </>
        )}
      </button>
      {inSession && (
        <button
          type="button"
          className="icon-btn"
          aria-label="Finish session"
          title="Finish and log session"
          disabled={timer.elapsedSeconds < 5}
          onClick={actions.stopAndLogTimer}
        >
          <Square size={14} fill="currentColor" />
        </button>
      )}
    </div>
  );
}

export function FocusView({ expanded }: { expanded: boolean }) {
  const { state, actions } = useFocused();
  const { timer } = state;
  const selected = state.tasks.find(task => !task.completed && task.id === timer.activeTaskId);
  const inSession = timer.running || timer.elapsedSeconds > 0;
  const sprint = timer.mode === 'focus';

  return (
    <div className="focus-view">
      <section className="focus-hero" data-running={timer.running}>
        <div className="row-between session-tools">
          <div className="segmented-pill">
            {(['focus', 'stopwatch'] as const).map(mode => (
              <button
                key={mode}
                type="button"
                className={timer.mode === mode ? 'seg-opt active' : 'seg-opt'}
                aria-pressed={timer.mode === mode}
                disabled={inSession}
                onClick={() => actions.setTimerConfig({ mode })}
              >
                {mode === 'focus' ? 'Sprint' : 'Stopwatch'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="session-guard"
            aria-pressed={timer.autoLockGuard}
            disabled={state.lockdown.active && state.lockdown.strictMode && timer.autoLockGuard}
            aria-label="Use Guard during sessions"
            title="Use Guard during sessions"
            onClick={() => actions.setTimerConfig({ autoLockGuard: !timer.autoLockGuard })}
          >
            <Shield size={13} />
            Guard {timer.autoLockGuard ? 'on' : 'off'}
          </button>
        </div>
        <FocusPicker />
        <div className="focus-caption">
          {selected ? (
            <>
              {formatDurationCompact(selected.todaySeconds ?? 0)} today ·{' '}
              {formatDurationCompact(selected.totalSeconds)} total
            </>
          ) : (
            'Track time without a task'
          )}
        </div>
        <TimerDial />
        {sprint && !inSession && (
          <div className="focus-presets">
            {SPRINT_PRESETS.map(mins => (
              <button
                key={mins}
                type="button"
                aria-pressed={timer.targetSeconds === mins * 60}
                onClick={() => actions.setTimerConfig({ targetSeconds: mins * 60 })}
              >
                {mins}m
              </button>
            ))}
          </div>
        )}
        {inSession && <p className="focus-warning">Switching tasks ends this session.</p>}
        <SessionControls />
      </section>
      <FocusStatsSection
        expandedView={expanded}
        state={state}
        onSelect={activeTaskId => actions.setTimerConfig({ activeTaskId })}
      />
    </div>
  );
}
