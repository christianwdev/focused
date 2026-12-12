import { useRef, useEffect, useState } from 'react';
import { Plus, X, Search } from 'lucide-react';
import { useFocused } from '../../context/FocusedContext';
import type { AppState } from '../../../shared/types';
import { GuardAddBar } from './GuardAddBar';
import { GuardedAppRow } from './GuardedAppRow';
import { GuardedSiteRow } from './GuardedSiteRow';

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

function CreateRule({ onAdded }: { onAdded: (kind: 'Apps' | 'Sites') => void }) {
  const { state, actions, showError } = useFocused();
  const existingProcesses = new Set(state.guardedApps.map(a => a.processName.toLowerCase()));

  const existingDomains = new Set(
    state.guardedSites.flatMap(s => s.domains.map(d => d.toLowerCase())),
  );

  return (
    <div className="guard-create">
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
    </div>
  );
}

type Filter = 'All' | 'Apps' | 'Sites';

function RuleList({ filter, query }: { filter: Filter; query: string }) {
  const { state, actions } = useFocused();
  const strictActive = state.lockdown.active && state.lockdown.strictMode;
  const totalRules = state.guardedSites.length + state.guardedApps.length;
  const showApps = filter !== 'Sites';
  const showSites = filter !== 'Apps';

  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase());
  const apps = showApps ? state.guardedApps.filter(a => matches(a.name + ' ' + a.processName)) : [];

  const sites = showSites
    ? state.guardedSites.filter(s => matches(s.name + ' ' + s.domains.join(' ')))
    : [];

  const visibleCount = apps.length + sites.length;
  const visibleEnabled = [...apps, ...sites].filter(rule => rule.enabled).length;

  const { bulkBusy, handleBulkAll } = useBulkRules(apps, sites);

  return (
    <div className="surface-group rule-list" key={filter}>
      {visibleCount === 0 ? (
        <div className="empty-state">
          {totalRules
            ? 'No matching rules. Try another filter.'
            : 'Add an app or website to get started.'}
        </div>
      ) : (
        <>
          {sites.map(site => (
            <GuardedSiteRow
              key={site.id}
              site={site}
              strictActive={strictActive}
              onUpdate={patch => actions.updateGuardedSite(site.id, patch)}
              onDelete={() => actions.deleteGuardedSite(site.id)}
            />
          ))}

          {apps.map(appItem => (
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
  );
}

export function GuardRules({ totalEnabled }: { totalEnabled: number }) {
  const { state } = useFocused();
  const [filter, setFilter] = useState<Filter>('All');
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  const search = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (searching) field.current?.focus();
  }, [searching]);

  const closeSearch = () => {
    setSearching(false);
    setQuery('');

    if (searching) search.current?.focus();
  };

  const totalRules = state.guardedSites.length + state.guardedApps.length;

  const counts = {
    All: totalRules,
    Apps: state.guardedApps.length,
    Sites: state.guardedSites.length,
  };

  const onAdded = (kind: 'Apps' | 'Sites') => {
    setSearching(false);
    setQuery('');
    setFilter(kind);
    setAdding(false);
  };

  return (
    <section className="guard-rules">
      <div className="row-between guard-rule-title">
        <h2>
          Rules <span>{totalEnabled} enabled</span>
        </h2>
        <button
          type="button"
          className={adding ? 'btn' : 'btn btn-primary'}
          aria-expanded={adding}
          onClick={() => {
            setSearching(false);
            setQuery('');
            setAdding(v => !v);
          }}
        >
          {adding ? <X size={12} /> : <Plus size={12} />}
          {adding ? 'Close' : 'Add rule'}
        </button>
      </div>
      {adding && <CreateRule onAdded={onAdded} />}
      {totalRules > 0 && (
        <div className="rule-tools">
          <div className="guard-filters">
            {(['All', 'Apps', 'Sites'] as const).map(kind => (
              <button
                type="button"
                key={kind}
                className={filter === kind ? 'active' : ''}
                aria-pressed={filter === kind}
                onClick={() => setFilter(kind)}
              >
                {kind} <span>{counts[kind]}</span>
              </button>
            ))}
          </div>
          <button
            className="icon-btn"
            ref={search}
            title="Find a rule"
            aria-label="Search rules"
            aria-expanded={searching}
            type="button"
            onClick={() => {
              if (searching) closeSearch();
              else {
                setAdding(false);
                setSearching(true);
              }
            }}
          >
            <Search size={15} />
          </button>
        </div>
      )}
      {searching && (
        <div className="guard-rule-search">
          <Search size={14} />
          <input
            ref={field}
            aria-label="Find a rule"
            placeholder="Find a rule"
            value={query}
            onKeyDown={e => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeSearch();
              }
            }}
            onChange={e => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="icon-btn"
            aria-label="Close rule search"
            onClick={closeSearch}
          >
            <X size={14} />
          </button>
        </div>
      )}
      <RuleList filter={filter} query={query} />
    </section>
  );
}
