import { useEffect, useState } from 'react';
import { AlertTriangle, Lock, ShieldAlert, ChevronDown, Unlock } from 'lucide-react';
import type { AppState } from '../../../shared/types';
import { formatClock, formatTimeOfDay } from '../../utils/format';
import { formatDurationLabel } from '../../utils/guardInput';

const LOCKDOWN_PRESETS = [
  { label: '30m', mins: 30 },
  { label: '1h', mins: 60 },
  { label: '2h', mins: 120 },
  { label: '4h', mins: 240 },
] as const;

interface ActiveLockdownCardProps {
  lockdown: AppState['lockdown'];
  totalEnabled: number;
  onStopLockdown: () => Promise<void>;
  onOpenOverride: () => void;
}

function ActiveLockdownCard({
  lockdown,
  totalEnabled,
  onStopLockdown,
  onOpenOverride,
}: ActiveLockdownCardProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);

    return () => clearInterval(id);
  }, []);

  const remainingSec = lockdown.endsAt
    ? Math.max(0, Math.ceil((new Date(lockdown.endsAt).getTime() - nowMs) / 1000))
    : 0;

  const totalSec = Math.max(60, (lockdown.durationMinutes || 60) * 60);
  const pct = Math.min(100, Math.max(0, ((totalSec - remainingSec) / totalSec) * 100));
  const strictActive = lockdown.strictMode;
  const ruleLabel = totalEnabled === 1 ? 'rule' : 'rules';

  return (
    <div className="lockdown-active-box">
      <div className="row-between">
        <div className="guard-hero-left">
          <div className="guard-hero-icon locked">
            <ShieldAlert size={15} />
          </div>
          <div>
            <div className="guard-hero-title locked">Hard Lockdown Active</div>
            <div className="guard-hero-sub">
              {strictActive
                ? 'Strict Mode · Rules & quit locked'
                : `Blocking ${String(totalEnabled)} active ${ruleLabel}`}
            </div>
          </div>
        </div>
        <span className="tabular guard-lockdown-clock">{formatClock(remainingSec)}</span>
      </div>

      <div className="progress-bar">
        <div className="progress-bar-fill danger" style={{ width: `${String(pct)}%` }} />
      </div>

      <div className="row-between">
        <span className="guard-hero-sub">
          Ends {lockdown.endsAt ? formatTimeOfDay(lockdown.endsAt) : '--'}
        </span>
        {strictActive ? (
          <button type="button" className="btn btn-sm btn-danger-soft" onClick={onOpenOverride}>
            <AlertTriangle size={11} />
            Emergency Override
          </button>
        ) : (
          <button type="button" className="btn btn-sm btn-danger-soft" onClick={onStopLockdown}>
            <Unlock size={11} />
            End Lockdown
          </button>
        )}
      </div>
    </div>
  );
}

interface LockdownHeroProps {
  lockdown: AppState['lockdown'];
  totalEnabled: number;
  lockDuration: number;
  strictMode: boolean;
  onChangeDuration: (mins: number) => void;
  onToggleStrict: () => void;
  onStartLockdown: () => Promise<void>;
  onStopLockdown: () => Promise<void>;
  onOpenOverride: () => void;
}

export function LockdownHero({
  lockdown,
  totalEnabled,
  lockDuration,
  strictMode,
  onChangeDuration,
  onToggleStrict,
  onStartLockdown,
  onStopLockdown,
  onOpenOverride,
}: LockdownHeroProps) {
  const [configOpen, setConfigOpen] = useState(false);

  if (lockdown.active) {
    return (
      <ActiveLockdownCard
        lockdown={lockdown}
        totalEnabled={totalEnabled}
        onStopLockdown={onStopLockdown}
        onOpenOverride={onOpenOverride}
      />
    );
  }

  return (
    <div className="guard-lockdown-card">
      <div className="guard-lockdown-head">
        <button
          type="button"
          className="guard-lockdown-summary"
          aria-expanded={configOpen}
          onClick={() => setConfigOpen(v => !v)}
          title="Configure lockdown duration & strict mode"
        >
          <div aria-hidden="true" className="guard-hero-icon">
            <Lock size={13} />
          </div>
          <div className="guard-lockdown-meta">
            <div className="guard-hero-title">Hard Lockdown</div>
            <div className="guard-hero-sub">
              <span>{formatDurationLabel(lockDuration)}</span>
              <span>·</span>
              <span>{strictMode ? 'Strict' : 'Standard'}</span>
            </div>
          </div>
          <ChevronDown className="rule-caret" size={16} />
        </button>
      </div>

      <div
        className="guard-reveal"
        data-open={configOpen}
        ref={el => {
          if (el) el.inert = !configOpen;
        }}
      >
        <div>
          <div className="guard-lockdown-drawer">
            <p className="muted">Block all enabled rules, even when the timer is off.</p>
            <div className="guard-preset-grid">
              {LOCKDOWN_PRESETS.map(p => (
                <button
                  key={p.mins}
                  type="button"
                  aria-pressed={lockDuration === p.mins}
                  className={`guard-preset-pill ${lockDuration === p.mins ? 'active' : ''}`}
                  onClick={() => onChangeDuration(p.mins)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="guard-strict-row">
              <div>
                <div className="guard-strict-title">Strict Mode</div>
                <div className="guard-strict-sub">
                  Locks rules &amp; quit · 20s cooldown + phrase to unlock
                </div>
              </div>
              <button
                type="button"
                aria-pressed={strictMode}
                aria-label="Toggle Strict Mode"
                className={`toggle danger ${strictMode ? 'on' : ''}`}
                onClick={onToggleStrict}
              />
            </div>
            <button
              type="button"
              className="btn btn-danger"
              disabled={!totalEnabled}
              onClick={onStartLockdown}
            >
              <ShieldAlert size={13} />
              {totalEnabled
                ? 'Start lockdown for ' + formatDurationLabel(lockDuration)
                : 'Enable a rule to start'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
