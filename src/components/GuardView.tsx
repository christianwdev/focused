import { useState } from 'react';
import { GuardRules } from './guard/GuardRules';
import { ShieldCheck } from 'lucide-react';
import { useFocused } from '../context/FocusedContext';
import { EmergencyOverrideModal } from './guard/EmergencyOverrideModal';
import { HostsFooterStrip } from './guard/HostsFooterStrip';
import { LockdownHero } from './guard/LockdownHero';

export function GuardView() {
  const { state, actions, showError } = useFocused();
  const [lockDuration, setLockDuration] = useState(state.lockdown.durationMinutes || 60);
  const [strictMode, setStrictMode] = useState(state.lockdown.strictMode);
  const [overrideOpen, setOverrideOpen] = useState(false);

  const enabledSitesCount = state.guardedSites.filter(s => s.enabled).length;
  const enabledAppsCount = state.guardedApps.filter(a => a.enabled).length;

  const totalEnabled = enabledSitesCount + enabledAppsCount;

  const hasFocusRules = [...state.guardedSites, ...state.guardedApps].some(
    rule => rule.enabled && rule.blockDuringFocus,
  );

  const handleStartLockdown = async () => {
    if (totalEnabled === 0) {
      showError('Enable at least one rule below before starting Hard Lockdown.');

      return;
    }

    await actions.startLockdown(lockDuration, strictMode);
  };

  return (
    <div className="guard-view">
      <section className="guard-protection">
        {!state.lockdown.active && (
          <div className="guard-summary">
            <span className="protection-emblem" data-on={state.timer.autoLockGuard}>
              <ShieldCheck size={23} />
            </span>
            <div>
              <strong>
                {hasFocusRules && state.timer.running && state.timer.autoLockGuard
                  ? 'Guard on for this session'
                  : 'Guard during focus'}
              </strong>
              <p>
                {hasFocusRules
                  ? 'Close distracting apps and minimize blocked tabs during focus.'
                  : 'Enable a focus rule below to protect your sessions.'}
              </p>
            </div>
            <button
              className={state.timer.autoLockGuard ? 'toggle on' : 'toggle'}
              type="button"
              aria-label="Guard during focus"
              aria-pressed={state.timer.autoLockGuard}
              onClick={() => actions.setTimerConfig({ autoLockGuard: !state.timer.autoLockGuard })}
            />
          </div>
        )}
        <LockdownHero
          lockdown={state.lockdown}
          totalEnabled={totalEnabled}
          lockDuration={lockDuration}
          strictMode={strictMode}
          onChangeDuration={setLockDuration}
          onToggleStrict={() => setStrictMode(v => !v)}
          onStartLockdown={handleStartLockdown}
          onStopLockdown={() => actions.stopLockdown(false)}
          onOpenOverride={() => setOverrideOpen(true)}
        />
      </section>
      <GuardRules totalEnabled={totalEnabled} />
      <div className="guard-foot">
        <HostsFooterStrip
          hasSites={state.guardedSites.length > 0 || state.settings.hostsBlockingSynced}
          enabledSitesCount={enabledSitesCount}
          hostsSynced={state.settings.hostsBlockingSynced}
          recentBlocks={state.recentBlocks}
          onSyncHosts={actions.syncHostsBlock}
        />
      </div>
      {overrideOpen && state.lockdown.active && (
        <EmergencyOverrideModal
          onClose={() => setOverrideOpen(false)}
          onConfirmOverride={() => actions.stopLockdown(true)}
        />
      )}
    </div>
  );
}
