import { useEffect, useState } from 'react';
import { useFocused } from '../context/FocusedContext';
import { EmergencyOverrideModal } from './guard/EmergencyOverrideModal';
import { GuardAddBar } from './guard/GuardAddBar';
import { GuardedAppRow } from './guard/GuardedAppRow';
import { GuardedSiteRow } from './guard/GuardedSiteRow';
import { HostsFooterStrip } from './guard/HostsFooterStrip';
import { LockdownHero } from './guard/LockdownHero';

export function GuardView() {
  const { state, actions, showError } = useFocused();
  const [lockDuration, setLockDuration] = useState(state.lockdown.durationMinutes || 60);
  const [strictMode, setStrictMode] = useState(state.lockdown.strictMode);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);

    return () => clearInterval(id);
  }, []);

  const strictActive = state.lockdown.active && state.lockdown.strictMode;
  const existingProcesses = new Set(state.guardedApps.map(a => a.processName.toLowerCase()));

  const existingDomains = new Set(
    state.guardedSites.flatMap(s => s.domains.map(d => d.toLowerCase())),
  );

  const enabledSitesCount = state.guardedSites.filter(s => s.enabled).length;
  const enabledAppsCount = state.guardedApps.filter(a => a.enabled).length;
  const totalRules = state.guardedSites.length + state.guardedApps.length;
  const totalEnabled = enabledSitesCount + enabledAppsCount;

  const handleBulkAll = async (enable: boolean) => {
    setBulkBusy(true);

    try {
      const siteUpdates = state.guardedSites
        .filter(site => site.enabled !== enable)
        .map(site => actions.updateGuardedSite(site.id, { enabled: enable }));

      const appUpdates = state.guardedApps
        .filter(appItem => appItem.enabled !== enable)
        .map(appItem => actions.updateGuardedApp(appItem.id, { enabled: enable }));

      await Promise.all([...siteUpdates, ...appUpdates]);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleStartLockdown = async () => {
    if (totalEnabled === 0) {
      showError('Enable at least one rule below before starting Hard Lockdown.');

      return;
    }

    await actions.startLockdown(lockDuration, strictMode);
  };

  return (
    <>
      <LockdownHero
        lockdown={state.lockdown}
        nowMs={nowMs}
        totalEnabled={totalEnabled}
        lockDuration={lockDuration}
        strictMode={strictMode}
        onChangeDuration={setLockDuration}
        onToggleStrict={() => setStrictMode(v => !v)}
        onStartLockdown={handleStartLockdown}
        onStopLockdown={() => actions.stopLockdown(false)}
        onOpenOverride={() => setOverrideOpen(true)}
      />

      <GuardAddBar
        existingProcesses={existingProcesses}
        existingDomains={existingDomains}
        onError={showError}
        onGetRunningApps={actions.getRunningApps}
        onAddApp={actions.addGuardedApp}
        onAddSite={actions.addGuardedSite}
      />

      {totalRules > 0 && (
        <div className="guard-list-header">
          <span>
            Blocked distractions · {totalEnabled} of {totalRules} active
          </span>
          {!strictActive && (
            <button
              type="button"
              className="guard-bulk-btn"
              disabled={bulkBusy}
              onClick={() => handleBulkAll(totalEnabled < totalRules)}
            >
              {totalEnabled < totalRules ? 'Enable all' : 'Pause all'}
            </button>
          )}
        </div>
      )}

      <div className="surface-group">
        {totalRules === 0 ? (
          <div className="empty-state">
            No websites or apps guarded yet. Type a site or pick an open app above.
          </div>
        ) : (
          <>
            {state.guardedSites.map(site => (
              <GuardedSiteRow
                key={site.id}
                site={site}
                strictActive={strictActive}
                onUpdate={patch => actions.updateGuardedSite(site.id, patch)}
                onDelete={() => actions.deleteGuardedSite(site.id)}
              />
            ))}

            {state.guardedApps.map(appItem => (
              <GuardedAppRow
                key={appItem.id}
                app={appItem}
                strictActive={strictActive}
                onUpdate={patch => actions.updateGuardedApp(appItem.id, patch)}
                onDelete={() => actions.deleteGuardedApp(appItem.id)}
              />
            ))}
          </>
        )}
      </div>

      <HostsFooterStrip
        hasSites={state.guardedSites.length > 0}
        enabledSitesCount={enabledSitesCount}
        hostsSynced={state.settings.hostsBlockingSynced}
        recentBlocks={state.recentBlocks}
        onSyncHosts={actions.syncHostsBlock}
      />

      {overrideOpen && (
        <EmergencyOverrideModal
          onClose={() => setOverrideOpen(false)}
          onConfirmOverride={() => actions.stopLockdown(true)}
        />
      )}
    </>
  );
}
