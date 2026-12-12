import { useEffect, useState } from 'react';
import type { AppState } from '../../shared/types';
import { ShieldCheck, Plus, X } from 'lucide-react';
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
  const [overrideOpen, setOverrideOpen] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);

    return () => clearInterval(id);
  }, []);

  const enabledSitesCount = state.guardedSites.filter(s => s.enabled).length;
  const enabledAppsCount = state.guardedApps.filter(a => a.enabled).length;

  const totalEnabled = enabledSitesCount + enabledAppsCount;

  const handleStartLockdown = async () => {
    if (totalEnabled === 0) {
      showError('Enable at least one rule below before starting Hard Lockdown.');

      return;
    }

    await actions.startLockdown(lockDuration, strictMode);
  };

  return (
    <>
      {!state.lockdown.active && (
        <div className="guard-overview">
          <div className="row-between guard-summary">
            <span>
              <ShieldCheck size={16} /> Focus protection
            </span>
            <span className="tabular">
              {enabledAppsCount} apps · {enabledSitesCount} sites
            </span>
          </div>
          <div className="guard-status row-between">
            <div>
              <strong>
                {state.timer.running && state.timer.autoLockGuard
                  ? 'Guarding this session'
                  : 'Enable with focus timer'}
              </strong>
              <p>Close blocked apps and minimize blocked sites during focus.</p>
            </div>
            <button
              className={state.timer.autoLockGuard ? 'toggle on' : 'toggle'}
              type="button"
              aria-label="Guard during focus"
              aria-pressed={state.timer.autoLockGuard}
              onClick={() => actions.setTimerConfig({ autoLockGuard: !state.timer.autoLockGuard })}
            />
          </div>
        </div>
      )}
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

      <GuardRules totalEnabled={totalEnabled} />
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

function useBulkRules(apps: AppState['guardedApps'], sites: AppState['guardedSites']) {
  const { actions } = useFocused();
  const [bulkBusy, setBulkBusy] = useState(false);

  const handleBulkAll = async (enable: boolean) => {
    setBulkBusy(true);

    try {
      const siteUpdates = sites
        .filter(site => site.enabled !== enable)
        .map(site => actions.updateGuardedSite(site.id, { enabled: enable }));

      const appUpdates = apps
        .filter(appItem => appItem.enabled !== enable)
        .map(appItem => actions.updateGuardedApp(appItem.id, { enabled: enable }));

      await Promise.all([...siteUpdates, ...appUpdates]);
    } finally {
      setBulkBusy(false);
    }
  };

  return { bulkBusy, handleBulkAll };
}

function GuardRules({ totalEnabled }: { totalEnabled: number }) {
  const { state, actions, showError } = useFocused();
  const [filter, setFilter] = useState<'All' | 'Apps' | 'Sites'>('All');
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');

  const strictActive = state.lockdown.active && state.lockdown.strictMode;
  const existingProcesses = new Set(state.guardedApps.map(a => a.processName.toLowerCase()));

  const existingDomains = new Set(
    state.guardedSites.flatMap(s => s.domains.map(d => d.toLowerCase())),
  );

  const totalRules = state.guardedSites.length + state.guardedApps.length;

  const counts = {
    All: totalRules,
    Apps: state.guardedApps.length,
    Sites: state.guardedSites.length,
  };

  const showApps = filter !== 'Sites';
  const showSites = filter !== 'Apps';

  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase());
  const apps = showApps ? state.guardedApps.filter(a => matches(a.name + ' ' + a.processName)) : [];

  const sites = showSites
    ? state.guardedSites.filter(s => matches(s.name + ' ' + s.domains.join(' ')))
    : [];

  const visibleCount = apps.length + sites.length;
  const visibleEnabled = [...apps, ...sites].filter(rule => rule.enabled).length;

  const onAdded = (kind: 'Apps' | 'Sites') => {
    setQuery('');
    setFilter(kind);
    setAdding(false);
  };

  const { bulkBusy, handleBulkAll } = useBulkRules(apps, sites);

  return (
    <>
      <div className="row-between guard-rule-title">
        <div>
          <strong>Block rules</strong>{' '}
          <span>
            {totalEnabled} of {totalRules} enabled
          </span>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          aria-expanded={adding}
          onClick={() => setAdding(v => !v)}
        >
          {adding ? <X size={12} /> : <Plus size={12} />}
          {adding ? 'Close' : 'Add rule'}
        </button>
      </div>
      {adding && (
        <GuardAddBar
          existingProcesses={existingProcesses}
          existingDomains={existingDomains}
          onError={showError}
          onGetRunningApps={actions.getRunningApps}
          onAddApp={async payload => {
            const added = await actions.addGuardedApp(payload);

            if (added) onAdded('Apps');

            return added;
          }}
          onAddSite={async payload => {
            const added = await actions.addGuardedSite(payload);

            if (added) onAdded('Sites');

            return added;
          }}
        />
      )}
      {totalRules > 0 && (
        <div className="segmented-pill guard-filters">
          {(['All', 'Apps', 'Sites'] as const).map(kind => (
            <button
              type="button"
              key={kind}
              className={filter === kind ? 'seg-opt active' : 'seg-opt'}
              aria-pressed={filter === kind}
              onClick={() => setFilter(kind)}
            >
              {kind} {counts[kind]}
            </button>
          ))}
        </div>
      )}
      {totalRules > 0 && (
        <div className="guard-rule-search">
          <input
            aria-label="Find a rule"
            type="search"
            className="text-input"
            placeholder="Find a rule…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {!strictActive && visibleCount > 0 && (
            <button
              type="button"
              className="guard-bulk-btn"
              disabled={bulkBusy}
              onClick={() => handleBulkAll(visibleEnabled < visibleCount)}
            >
              {visibleEnabled < visibleCount ? 'Enable shown' : 'Pause shown'}
            </button>
          )}
        </div>
      )}
      <div className="surface-group">
        {visibleCount === 0 ? (
          <div className="empty-state">No matching rules. Clear the filters or add a rule.</div>
        ) : (
          <>
            {showSites &&
              sites.map(site => (
                <GuardedSiteRow
                  key={site.id}
                  site={site}
                  strictActive={strictActive}
                  onUpdate={patch => actions.updateGuardedSite(site.id, patch)}
                  onDelete={() => actions.deleteGuardedSite(site.id)}
                />
              ))}

            {showApps &&
              apps.map(appItem => (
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
    </>
  );
}
