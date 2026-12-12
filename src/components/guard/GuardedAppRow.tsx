import { RuleRow } from './RuleRow';
import { Shield } from 'lucide-react';
import type { AppState, GuardedAppPatch } from '../../../shared/types';
import { formatDurationCompact } from '../../utils/format';
import { formatDurationLabel } from '../../utils/guardInput';

type GuardedAppItem = AppState['guardedApps'][number];

const APP_LIMIT_OPTIONS: { label: string; value: number | null; danger?: boolean }[] = [
  { label: 'Focus only', value: null },
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '1h', value: 60 },
  { label: 'Always', value: 0, danger: true },
];

function getBudgetFillClass(usedPct: number): string {
  if (usedPct >= 100) return 'danger';

  if (usedPct >= 75) return 'warn';

  return '';
}

function getLimitPillClass(active: boolean, danger?: boolean): string {
  if (!active) return '';

  return danger ? 'active danger' : 'active';
}

interface GuardedAppDetailsProps {
  app: GuardedAppItem;
  hasCap: boolean;
  usedPct: number;
  isOverLimit: boolean;
  strictActive: boolean;
  onUpdate: (patch: GuardedAppPatch) => Promise<void>;
}

function GuardedAppDetails({
  app,
  hasCap,
  usedPct,
  isOverLimit,
  strictActive,
  onUpdate,
}: GuardedAppDetailsProps) {
  return (
    <>
      {hasCap && (
        <div className="guard-budget-wrap">
          <div className="row-between guard-budget-meta">
            <span>Daily budget</span>
            <span className={`tabular ${isOverLimit ? 'guard-budget-over' : ''}`}>
              {formatDurationCompact(app.usedSecondsToday)} /{' '}
              {formatDurationLabel(app.dailyLimitMinutes ?? 0)}
            </span>
          </div>
          <div className="progress-bar">
            <div
              className={`progress-bar-fill ${getBudgetFillClass(usedPct)}`}
              style={{ width: `${String(usedPct)}%` }}
            />
          </div>
        </div>
      )}

      <div className="guard-limit-rail">
        {APP_LIMIT_OPTIONS.map(opt => (
          <button
            key={opt.label}
            type="button"
            disabled={strictActive}
            aria-pressed={app.dailyLimitMinutes === opt.value}
            className={`guard-limit-pill ${getLimitPillClass(app.dailyLimitMinutes === opt.value, opt.danger)}`}
            onClick={() => {
              const patch: GuardedAppPatch = { dailyLimitMinutes: opt.value };

              if (opt.value === null) patch.blockDuringFocus = true;

              return onUpdate(patch);
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {hasCap && (
        <button
          type="button"
          disabled={strictActive}
          aria-pressed={app.blockDuringFocus}
          className={`guard-focus-toggle ${app.blockDuringFocus ? 'active' : ''}`}
          onClick={() => onUpdate({ blockDuringFocus: !app.blockDuringFocus })}
        >
          <Shield size={10} />
          <span>Also block during Focus sessions</span>
          <span className="guard-focus-state">{app.blockDuringFocus ? 'On' : 'Off'}</span>
        </button>
      )}
    </>
  );
}

interface GuardedAppRowProps {
  app: GuardedAppItem;
  strictActive: boolean;
  onUpdate: (patch: GuardedAppPatch) => Promise<void>;
  onDelete: () => Promise<void>;
}

function appPolicy(app: GuardedAppItem) {
  if (app.dailyLimitMinutes === null) return app.blockDuringFocus ? 'Focus' : 'Lockdown';

  if (app.dailyLimitMinutes === 0) return 'Always';

  return formatDurationLabel(app.dailyLimitMinutes) + '/day';
}

export function GuardedAppRow({ app, strictActive, onUpdate, onDelete }: GuardedAppRowProps) {
  const hasCap = app.dailyLimitMinutes !== null && app.dailyLimitMinutes > 0;
  const limitSec = hasCap ? (app.dailyLimitMinutes ?? 0) * 60 : 0;
  const usedPct = hasCap ? Math.min(100, (app.usedSecondsToday / limitSec) * 100) : 0;
  const isOverLimit = hasCap && app.usedSecondsToday >= limitSec;

  return (
    <RuleRow
      kind="app"
      name={app.name}
      enabled={app.enabled}
      target={app.processName}
      strictActive={strictActive}
      policy={appPolicy(app)}
      running={app.isRunningNow}
      safeNote={app.safeNote}
      blocked={isOverLimit || app.dailyLimitMinutes === 0}
      onToggle={() => onUpdate({ enabled: !app.enabled })}
      onDelete={onDelete}
    >
      <GuardedAppDetails
        app={app}
        hasCap={hasCap}
        usedPct={usedPct}
        isOverLimit={isOverLimit}
        strictActive={strictActive}
        onUpdate={onUpdate}
      />
    </RuleRow>
  );
}
