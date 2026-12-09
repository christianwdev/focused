import type React from 'react';
import { AppWindow, Shield, ShieldCheck, Trash2 } from 'lucide-react';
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

function getToggleTitle(enabled: boolean, strictActive: boolean): string {
  if (strictActive && enabled) return 'Locked during Strict Lockdown';
  return enabled ? 'Disable rule' : 'Enable rule';
}

function getBudgetFillClass(usedPct: number): string {
  if (usedPct >= 100) return 'danger';
  if (usedPct >= 75) return 'warn';
  return '';
}

function getLimitPillClass(active: boolean, danger?: boolean): string {
  if (!active) return '';
  return danger ? 'active danger' : 'active';
}

interface GuardedAppRowProps {
  app: GuardedAppItem;
  strictActive: boolean;
  onUpdate: (patch: GuardedAppPatch) => Promise<void>;
  onDelete: () => Promise<void>;
}

export const GuardedAppRow: React.FC<GuardedAppRowProps> = ({
  app,
  strictActive,
  onUpdate,
  onDelete,
}) => {
  const hasCap = app.dailyLimitMinutes !== null && app.dailyLimitMinutes > 0;
  const limitSec = hasCap ? (app.dailyLimitMinutes ?? 0) * 60 : 0;
  const usedPct = hasCap ? Math.min(100, (app.usedSecondsToday / limitSec) * 100) : 0;
  const isOverLimit = hasCap && app.usedSecondsToday >= limitSec;
  const isAlwaysBlocked = app.dailyLimitMinutes === 0;

  return (
    <div className={`guard-list-row ${app.enabled ? 'is-enabled' : 'is-disabled'}`}>
      <div className="row-between">
        <div className="guard-row-lead">
          <div className={`guard-kind-icon ${app.enabled ? 'active' : ''}`}>
            <AppWindow size={12} />
          </div>
          <div className="guard-item-info">
            <div className="guard-item-title-row">
              <span className="guard-item-name">{app.name}</span>
              {app.safeNote && (
                <span className="badge-safe" title={app.safeNote}>
                  <ShieldCheck size={9} />
                  Vanguard Safe
                </span>
              )}
              {app.isRunningNow && <span className="badge-open">OPEN</span>}
              {app.enabled && (isOverLimit || isAlwaysBlocked) && (
                <span className="badge-locked">LOCKED</span>
              )}
            </div>
            <div className="guard-item-sub tabular">
              {app.processName}
              {!app.enabled && app.dailyLimitMinutes !== null && (
                <span>
                  {' '}
                  ·{' '}
                  {app.dailyLimitMinutes === 0
                    ? 'Always blocked'
                    : `${String(app.dailyLimitMinutes)}m/day`}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="guard-row-controls">
          {!strictActive && (
            <button
              type="button"
              className="icon-btn danger guard-del-btn"
              onClick={() => void onDelete()}
              title="Remove app"
            >
              <Trash2 size={12} />
            </button>
          )}
          <button
            type="button"
            className={`toggle ${app.enabled ? 'on' : ''}`}
            disabled={strictActive && app.enabled}
            title={getToggleTitle(app.enabled, strictActive)}
            onClick={() => void onUpdate({ enabled: !app.enabled })}
          />
        </div>
      </div>

      {app.enabled && (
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
                className={`guard-limit-pill ${getLimitPillClass(app.dailyLimitMinutes === opt.value, opt.danger)}`}
                onClick={() =>
                  void onUpdate({
                    dailyLimitMinutes: opt.value,
                    ...(opt.value === null ? { blockDuringFocus: true } : {}),
                  })
                }
              >
                {opt.label}
              </button>
            ))}
          </div>

          {hasCap && (
            <button
              type="button"
              disabled={strictActive}
              className={`guard-focus-toggle ${app.blockDuringFocus ? 'active' : ''}`}
              onClick={() => void onUpdate({ blockDuringFocus: !app.blockDuringFocus })}
            >
              <Shield size={10} />
              <span>Also block during Focus sessions</span>
              <span className="guard-focus-state">{app.blockDuringFocus ? 'On' : 'Off'}</span>
            </button>
          )}
        </>
      )}
    </div>
  );
};
