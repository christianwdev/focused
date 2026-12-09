import { useEffect, useState } from 'react';
import type {
  AddGuardedAppPayload,
  AppState,
  GuardedAppPatch,
  GuardedSitePatch,
  RunningProcessInfo,
} from '../../shared/types';
import { EmergencyOverrideModal } from './guard/EmergencyOverrideModal';
import { GuardAddBar } from './guard/GuardAddBar';
import { GuardedAppRow } from './guard/GuardedAppRow';
import { GuardedSiteRow } from './guard/GuardedSiteRow';
import { HostsFooterStrip } from './guard/HostsFooterStrip';
import { LockdownHero } from './guard/LockdownHero';

interface GuardViewProps {
  state: AppState;
  onError: (msg: string) => void;
  onGetRunningApps: () => Promise<RunningProcessInfo[]>;
  onAddApp: (payload: AddGuardedAppPayload) => Promise<boolean>;
  onUpdateApp: (id: string, patch: GuardedAppPatch) => Promise<void>;
  onDeleteApp: (id: string) => Promise<void>;
  onAddSite: (payload: { name: string; domain: string; alwaysBlock?: boolean }) => Promise<boolean>;
  onUpdateSite: (id: string, patch: GuardedSitePatch) => Promise<void>;
  onDeleteSite: (id: string) => Promise<void>;
  onSyncHosts: (mode: 'apply' | 'clear') => Promise<void>;
  onStartLockdown: (durationMinutes: number, strictMode: boolean) => Promise<void>;
  onStopLockdown: (emergencyOverride?: boolean) => Promise<void>;
}

export function GuardView({
  state,
  onError,
  onGetRunningApps,
  onAddApp,
  onUpdateApp,
  onDeleteApp,
  onAddSite,
  onUpdateSite,
  onDeleteSite,
  onSyncHosts,
  onStartLockdown,
  onStopLockdown,
}: GuardViewProps) {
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
        .map(site => onUpdateSite(site.id, { enabled: enable }));

      const appUpdates = state.guardedApps
        .filter(appItem => appItem.enabled !== enable)
        .map(appItem => onUpdateApp(appItem.id, { enabled: enable }));

      await Promise.all([...siteUpdates, ...appUpdates]);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleStartLockdown = async () => {
    if (totalEnabled === 0) {
      onError('Enable at least one rule below before starting Hard Lockdown.');

      return;
    }

    await onStartLockdown(lockDuration, strictMode);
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
        onStopLockdown={() => onStopLockdown(false)}
        onOpenOverride={() => setOverrideOpen(true)}
      />

      <GuardAddBar
        existingProcesses={existingProcesses}
        existingDomains={existingDomains}
        onError={onError}
        onGetRunningApps={onGetRunningApps}
        onAddApp={onAddApp}
        onAddSite={onAddSite}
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
                onUpdate={patch => onUpdateSite(site.id, patch)}
                onDelete={() => onDeleteSite(site.id)}
              />
            ))}

            {state.guardedApps.map(appItem => (
              <GuardedAppRow
                key={appItem.id}
                app={appItem}
                strictActive={strictActive}
                onUpdate={patch => onUpdateApp(appItem.id, patch)}
                onDelete={() => onDeleteApp(appItem.id)}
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
        onSyncHosts={onSyncHosts}
      />

      {overrideOpen && (
        <EmergencyOverrideModal
          onClose={() => setOverrideOpen(false)}
          onConfirmOverride={() => onStopLockdown(true)}
        />
      )}
    </>
  );
}
