import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Globe,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { AppState, GuardedApp, GuardedSite, RunningProcessInfo } from '../../shared/types';
import { formatClock, formatDurationCompact, formatTimeOfDay } from '../utils/format';

interface GuardViewProps {
  state: AppState;
  onError: (msg: string) => void;
  onInfo: (msg: string) => void;
  onAddApp: (payload: {
    name: string;
    processName: string;
    extraProcesses?: string[];
    skipIfRunning?: string[];
    safeNote?: string;
    dailyLimitMinutes: number | null;
    blockDuringFocus?: boolean;
  }) => Promise<boolean>;
  onUpdateApp: (
    id: string,
    patch: Partial<Pick<GuardedApp, 'name' | 'dailyLimitMinutes' | 'enabled' | 'blockDuringFocus'>>,
  ) => Promise<void>;
  onDeleteApp: (id: string) => Promise<void>;
  onAddSite: (payload: { name: string; domain: string; alwaysBlock?: boolean }) => Promise<boolean>;
  onUpdateSite: (
    id: string,
    patch: Partial<Pick<GuardedSite, 'enabled' | 'blockDuringFocus' | 'alwaysBlock'>>,
  ) => Promise<void>;
  onDeleteSite: (id: string) => Promise<void>;
  onSyncHosts: (mode: 'apply' | 'clear') => Promise<void>;
  onStartLockdown: (durationMinutes: number, strictMode: boolean) => Promise<void>;
  onStopLockdown: (emergencyOverride?: boolean) => Promise<void>;
}

const LOCKDOWN_PRESETS = [
  { label: '30m', mins: 30 },
  { label: '1h', mins: 60 },
  { label: '2h', mins: 120 },
  { label: '4h', mins: 240 },
];

const APP_LIMIT_OPTIONS: { label: string; value: number | null; danger?: boolean }[] = [
  { label: 'Focus only', value: null },
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '1h', value: 60 },
  { label: 'Always', value: 0, danger: true },
];

type QuickPreset =
  | { kind: 'site'; name: string; domain: string }
  | {
      kind: 'app';
      name: string;
      processName: string;
      extraProcesses?: string[];
      skipIfRunning?: string[];
      safeNote?: string;
      limit: number;
    };

const QUICK_PRESETS: QuickPreset[] = [
  { kind: 'site', name: 'X / Twitter', domain: 'x.com' },
  { kind: 'site', name: 'YouTube', domain: 'youtube.com' },
  { kind: 'site', name: 'Reddit', domain: 'reddit.com' },
  { kind: 'site', name: 'Instagram', domain: 'instagram.com' },
  { kind: 'site', name: 'TikTok', domain: 'tiktok.com' },
  {
    kind: 'app',
    name: 'Riot Client',
    processName: 'riotclientux.exe',
    extraProcesses: ['riotclientservices.exe', 'leagueclientux.exe', 'leagueclient.exe'],
    skipIfRunning: ['valorant-win64-shipping.exe', 'league of legends.exe'],
    safeNote: 'Safe launcher block — never touches Vanguard (vgc) and skips active matches.',
    limit: 30,
  },
  { kind: 'app', name: 'Discord', processName: 'discord.exe', limit: 45 },
  { kind: 'app', name: 'Steam', processName: 'steam.exe', limit: 30 },
  { kind: 'app', name: 'Spotify', processName: 'spotify.exe', limit: 60 },
];

const OVERRIDE_PHRASE = 'i choose to break focus';

function formatDurationLabel(mins: number): string {
  if (mins >= 60 && mins % 60 === 0) return `${String(mins / 60)}h`;
  return `${String(mins)}m`;
}

function looksLikeWebsite(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  if (lower.endsWith('.exe')) return false;
  if (lower.startsWith('http://') || lower.startsWith('https://')) return true;
  return lower.includes('.');
}

export const GuardView: React.FC<GuardViewProps> = ({
  state,
  onError,
  onAddApp,
  onUpdateApp,
  onDeleteApp,
  onAddSite,
  onUpdateSite,
  onDeleteSite,
  onSyncHosts,
  onStartLockdown,
  onStopLockdown,
}) => {
  const [lockdownConfigOpen, setLockdownConfigOpen] = useState(false);
  const [lockDuration, setLockDuration] = useState(state.lockdown.durationMinutes || 60);
  const [strictMode, setStrictMode] = useState(state.lockdown.strictMode);
  const [nowMs, setNowMs] = useState(Date.now());
  const [syncingHosts, setSyncingHosts] = useState(false);

  const [addQuery, setAddQuery] = useState('');
  const [openAppsOpen, setOpenAppsOpen] = useState(false);
  const [runningApps, setRunningApps] = useState<RunningProcessInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideCountdown, setOverrideCountdown] = useState(20);
  const [overrideInput, setOverrideInput] = useState('');

  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!overrideOpen) return undefined;
    setOverrideCountdown(20);
    setOverrideInput('');
    const id = setInterval(() => {
      setOverrideCountdown(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [overrideOpen]);

  useEffect(() => {
    if (!openAppsOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && e.target instanceof Node && !pickerRef.current.contains(e.target)) {
        setOpenAppsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenAppsOpen(false);
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [openAppsOpen]);

  const lockdownRemainingSec =
    state.lockdown.active && state.lockdown.endsAt
      ? Math.max(0, Math.ceil((new Date(state.lockdown.endsAt).getTime() - nowMs) / 1000))
      : 0;

  const lockdownTotalSec = Math.max(60, (state.lockdown.durationMinutes || 60) * 60);
  const lockdownPct = state.lockdown.active
    ? Math.min(
        100,
        Math.max(0, ((lockdownTotalSec - lockdownRemainingSec) / lockdownTotalSec) * 100),
      )
    : 0;

  const strictActive = state.lockdown.active && state.lockdown.strictMode;

  const handleScanRunning = async () => {
    setScanning(true);
    try {
      const list = await window.lockin.getRunningApps();
      setRunningApps(list);
    } catch {
      onError('Could not scan running Windows apps.');
    } finally {
      setScanning(false);
    }
  };

  const handleAddPreset = async (preset: QuickPreset) => {
    if (preset.kind === 'site') {
      await onAddSite({ name: preset.name, domain: preset.domain, alwaysBlock: false });
      return;
    }
    await onAddApp({
      name: preset.name,
      processName: preset.processName,
      extraProcesses: preset.extraProcesses,
      skipIfRunning: preset.skipIfRunning,
      safeNote: preset.safeNote,
      dailyLimitMinutes: preset.limit,
      blockDuringFocus: true,
    });
  };

  const handleUnifiedAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = addQuery.trim();
    if (!raw) return;

    const lower = raw.toLowerCase();
    const matchedPreset = QUICK_PRESETS.find(p =>
      p.kind === 'site'
        ? p.name.toLowerCase() === lower || p.domain.toLowerCase() === lower
        : p.name.toLowerCase() === lower || p.processName.toLowerCase() === lower,
    );
    if (matchedPreset) {
      await handleAddPreset(matchedPreset);
      setAddQuery('');
      setOpenAppsOpen(false);
      return;
    }

    const matchedRunning = runningApps.find(
      r => r.displayName.toLowerCase() === lower || r.processName.toLowerCase() === lower,
    );
    if (matchedRunning) {
      const ok = await onAddApp({
        name: matchedRunning.displayName,
        processName: matchedRunning.processName,
        dailyLimitMinutes: null,
        blockDuringFocus: true,
      });
      if (ok) {
        setAddQuery('');
        setOpenAppsOpen(false);
      }
      return;
    }

    if (looksLikeWebsite(raw)) {
      const ok = await onAddSite({ name: '', domain: raw, alwaysBlock: false });
      if (ok) {
        setAddQuery('');
        setOpenAppsOpen(false);
      }
      return;
    }

    const ok = await onAddApp({
      name: raw.replace(/\.exe$/i, ''),
      processName: raw,
      dailyLimitMinutes: null,
      blockDuringFocus: true,
    });
    if (ok) {
      setAddQuery('');
      setOpenAppsOpen(false);
    }
  };

  const handleSyncHosts = async (mode: 'apply' | 'clear') => {
    setSyncingHosts(true);
    try {
      await onSyncHosts(mode);
    } finally {
      setSyncingHosts(false);
    }
  };

  const existingProcesses = new Set(state.guardedApps.map(a => a.processName.toLowerCase()));
  const existingDomains = new Set(
    state.guardedSites.flatMap(s => s.domains.map(d => d.toLowerCase())),
  );
  const enabledSitesCount = state.guardedSites.filter(s => s.enabled).length;
  const enabledAppsCount = state.guardedApps.filter(a => a.enabled).length;
  const totalRules = state.guardedSites.length + state.guardedApps.length;
  const totalEnabled = enabledSitesCount + enabledAppsCount;

  const availablePresets = QUICK_PRESETS.filter(p =>
    p.kind === 'site'
      ? !existingDomains.has(p.domain.toLowerCase())
      : !existingProcesses.has(p.processName.toLowerCase()),
  );

  const normalizedQuery = addQuery.trim().toLowerCase();
  const filteredRunningApps = runningApps.filter(proc => {
    if (existingProcesses.has(proc.processName.toLowerCase())) return false;
    if (!normalizedQuery) return true;
    return (
      proc.displayName.toLowerCase().includes(normalizedQuery) ||
      proc.processName.toLowerCase().includes(normalizedQuery)
    );
  });

  const handleBulkAll = async (enable: boolean) => {
    setBulkBusy(true);
    try {
      for (const site of state.guardedSites) {
        if (site.enabled !== enable) {
          await onUpdateSite(site.id, { enabled: enable });
        }
      }
      for (const appItem of state.guardedApps) {
        if (appItem.enabled !== enable) {
          await onUpdateApp(appItem.id, { enabled: enable });
        }
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleStartLockdownClick = async () => {
    if (totalEnabled === 0) {
      onError('Enable at least one rule below before starting Hard Lockdown.');
      return;
    }
    await onStartLockdown(lockDuration, strictMode);
  };

  return (
    <>
      {/* HARD LOCKDOWN HERO */}
      {state.lockdown.active ? (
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
                    : `Blocking ${String(totalEnabled)} active ${totalEnabled === 1 ? 'rule' : 'rules'}`}
                </div>
              </div>
            </div>
            <span className="tabular guard-lockdown-clock">
              {formatClock(lockdownRemainingSec)}
            </span>
          </div>

          <div className="progress-bar">
            <div className="progress-bar-fill danger" style={{ width: `${lockdownPct}%` }} />
          </div>

          <div className="row-between">
            <span className="guard-hero-sub">
              Ends {state.lockdown.endsAt ? formatTimeOfDay(state.lockdown.endsAt) : '--'}
            </span>
            {strictActive ? (
              <button
                type="button"
                className="btn btn-sm btn-danger-soft"
                onClick={() => setOverrideOpen(true)}
              >
                <AlertTriangle size={11} />
                Emergency Override
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-danger-soft"
                onClick={() => void onStopLockdown(false)}
              >
                <Unlock size={11} />
                End Lockdown
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="guard-lockdown-card">
          <div className="guard-lockdown-head">
            <button
              type="button"
              className="guard-lockdown-summary"
              onClick={() => setLockdownConfigOpen(v => !v)}
              title="Configure lockdown duration & strict mode"
            >
              <div className="guard-hero-icon">
                <Lock size={13} />
              </div>
              <div className="guard-lockdown-meta">
                <div className="guard-hero-title">Hard Lockdown</div>
                <div className="guard-hero-sub">
                  <span>{formatDurationLabel(lockDuration)}</span>
                  <span>·</span>
                  <span>{strictMode ? 'Strict' : 'Standard'}</span>
                  <SlidersHorizontal size={10} style={{ marginLeft: 2, opacity: 0.7 }} />
                </div>
              </div>
            </button>

            <button
              type="button"
              className={`btn btn-sm ${totalEnabled > 0 ? 'btn-danger' : 'btn-danger-soft'} guard-lock-cta`}
              onClick={() => void handleStartLockdownClick()}
            >
              <ShieldAlert size={12} />
              Lock {formatDurationLabel(lockDuration)}
            </button>
          </div>

          {lockdownConfigOpen && (
            <div className="guard-lockdown-drawer">
              <div className="guard-preset-grid">
                {LOCKDOWN_PRESETS.map(p => (
                  <button
                    key={p.mins}
                    type="button"
                    className={`guard-preset-pill ${lockDuration === p.mins ? 'active' : ''}`}
                    onClick={() => setLockDuration(p.mins)}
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
                  className={`toggle danger ${strictMode ? 'on' : ''}`}
                  onClick={() => setStrictMode(!strictMode)}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* UNIFIED ADD SITE OR APP BAR */}
      <div className="guard-picker-wrap" ref={pickerRef}>
        <form onSubmit={e => void handleUnifiedAdd(e)} className="guard-add-bar">
          {looksLikeWebsite(addQuery) ? (
            <Globe size={13} className="guard-add-icon" />
          ) : (
            <Shield size={13} className="guard-add-icon" />
          )}
          <input
            className="guard-add-input"
            placeholder="Block a site or app (x.com, discord.exe)..."
            value={addQuery}
            onChange={e => setAddQuery(e.target.value)}
          />
          {addQuery.trim() ? (
            <button type="submit" className="btn btn-sm btn-primary guard-add-submit">
              <Plus size={12} />
              Add
            </button>
          ) : (
            <button
              type="button"
              className={`guard-mini-btn ${openAppsOpen ? 'active' : ''}`}
              title="Pick from currently open Windows apps"
              onClick={() => {
                const next = !openAppsOpen;
                setOpenAppsOpen(next);
                if (next) void handleScanRunning();
              }}
            >
              <AppWindow size={10} />
              Open apps
            </button>
          )}
        </form>

        {openAppsOpen && (
          <div className="guard-picker-popover">
            <div className="guard-picker-head">
              <span>Running Windows Apps</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  className="guard-picker-close"
                  onClick={() => void handleScanRunning()}
                  disabled={scanning}
                  title="Refresh open apps"
                >
                  <RefreshCw size={11} className={scanning ? 'spin' : ''} />
                </button>
                <button
                  type="button"
                  className="guard-picker-close"
                  onClick={() => setOpenAppsOpen(false)}
                >
                  <X size={12} />
                </button>
              </div>
            </div>

            {filteredRunningApps.length > 0 ? (
              <div className="guard-running-list">
                {filteredRunningApps.map(proc => (
                  <button
                    key={proc.processName}
                    type="button"
                    className="guard-picker-item"
                    onClick={() => {
                      void onAddApp({
                        name: proc.displayName,
                        processName: proc.processName,
                        dailyLimitMinutes: null,
                        blockDuringFocus: true,
                      }).then(ok => {
                        if (ok) {
                          setAddQuery('');
                          setOpenAppsOpen(false);
                        }
                        return undefined;
                      });
                    }}
                  >
                    <div className="guard-item-info">
                      <span className="guard-running-name">{proc.displayName}</span>
                      <span className="guard-item-sub tabular">{proc.processName}</span>
                    </div>
                    <span className="guard-picker-add">
                      <Plus size={11} />
                      Block
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="guard-drawer-empty">
                {scanning ? 'Scanning open Windows apps...' : 'All open apps are already added.'}
              </div>
            )}
          </div>
        )}
      </div>

      {/* QUICK ADD PRESETS (SITES + APPS TOGETHER) */}
      {availablePresets.length > 0 && (
        <div className="guard-presets-row">
          {availablePresets.slice(0, 6).map(preset => (
            <button
              key={preset.kind === 'site' ? preset.domain : preset.processName}
              type="button"
              className="guard-quick-chip"
              onClick={() => void handleAddPreset(preset)}
            >
              <Plus size={10} />
              {preset.name}
            </button>
          ))}
        </div>
      )}

      {/* UNIFIED BLOCKLIST HEADER */}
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
              onClick={() => void handleBulkAll(totalEnabled < totalRules)}
            >
              {totalEnabled < totalRules ? 'Enable all' : 'Pause all'}
            </button>
          )}
        </div>
      )}

      {/* UNIFIED LIST OF SITES & APPS */}
      <div className="surface-group">
        {totalRules === 0 ? (
          <div className="empty-state">
            No websites or apps guarded yet. Type a site or pick an open app above.
          </div>
        ) : (
          <>
            {state.guardedSites.map(site => (
              <div
                key={site.id}
                className={`guard-list-row ${site.enabled ? 'is-enabled' : 'is-disabled'}`}
              >
                <div className="row-between">
                  <div className="guard-row-lead">
                    <div className={`guard-kind-icon ${site.enabled ? 'active' : ''}`}>
                      <Globe size={12} />
                    </div>
                    <div className="guard-item-info">
                      <div className="guard-item-title-row">
                        <span className="guard-item-name">{site.name}</span>
                        {site.enabled && site.alwaysBlock && (
                          <span className="badge-locked">24/7</span>
                        )}
                      </div>
                      <div className="guard-item-sub tabular">{site.domains[0]}</div>
                    </div>
                  </div>

                  <div className="guard-row-controls">
                    {!strictActive && (
                      <button
                        type="button"
                        className="icon-btn danger guard-del-btn"
                        onClick={() => void onDeleteSite(site.id)}
                        title="Remove website"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`toggle ${site.enabled ? 'on' : ''}`}
                      disabled={strictActive && site.enabled}
                      title={
                        strictActive && site.enabled
                          ? 'Locked during Strict Lockdown'
                          : site.enabled
                            ? 'Disable rule'
                            : 'Enable rule'
                      }
                      onClick={() => void onUpdateSite(site.id, { enabled: !site.enabled })}
                    />
                  </div>
                </div>

                {site.enabled && (
                  <div className="guard-mode-rail">
                    <button
                      type="button"
                      className={`guard-mode-btn ${!site.alwaysBlock ? 'active mint' : ''}`}
                      disabled={strictActive}
                      onClick={() =>
                        void onUpdateSite(site.id, { alwaysBlock: false, blockDuringFocus: true })
                      }
                    >
                      <Clock size={10} />
                      Focus &amp; Lockdown
                    </button>
                    <button
                      type="button"
                      className={`guard-mode-btn ${site.alwaysBlock ? 'active danger' : ''}`}
                      disabled={strictActive}
                      onClick={() => void onUpdateSite(site.id, { alwaysBlock: true })}
                    >
                      <Lock size={10} />
                      Always Block
                    </button>
                  </div>
                )}
              </div>
            ))}

            {state.guardedApps.map(appItem => {
              const hasCap = appItem.dailyLimitMinutes !== null && appItem.dailyLimitMinutes > 0;
              const limitSec = hasCap ? (appItem.dailyLimitMinutes ?? 0) * 60 : 0;
              const usedPct = hasCap
                ? Math.min(100, (appItem.usedSecondsToday / limitSec) * 100)
                : 0;
              const isOverLimit = hasCap && appItem.usedSecondsToday >= limitSec;
              const isAlwaysBlocked = appItem.dailyLimitMinutes === 0;

              return (
                <div
                  key={appItem.id}
                  className={`guard-list-row ${appItem.enabled ? 'is-enabled' : 'is-disabled'}`}
                >
                  <div className="row-between">
                    <div className="guard-row-lead">
                      <div className={`guard-kind-icon ${appItem.enabled ? 'active' : ''}`}>
                        <AppWindow size={12} />
                      </div>
                      <div className="guard-item-info">
                        <div className="guard-item-title-row">
                          <span className="guard-item-name">{appItem.name}</span>
                          {appItem.safeNote && (
                            <span className="badge-safe" title={appItem.safeNote}>
                              <ShieldCheck size={9} />
                              Vanguard Safe
                            </span>
                          )}
                          {appItem.isRunningNow && <span className="badge-open">OPEN</span>}
                          {appItem.enabled && (isOverLimit || isAlwaysBlocked) && (
                            <span className="badge-locked">LOCKED</span>
                          )}
                        </div>
                        <div className="guard-item-sub tabular">
                          {appItem.processName}
                          {!appItem.enabled && appItem.dailyLimitMinutes !== null && (
                            <span>
                              {' '}
                              ·{' '}
                              {appItem.dailyLimitMinutes === 0
                                ? 'Always blocked'
                                : `${String(appItem.dailyLimitMinutes)}m/day`}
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
                          onClick={() => void onDeleteApp(appItem.id)}
                          title="Remove app"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`toggle ${appItem.enabled ? 'on' : ''}`}
                        disabled={strictActive && appItem.enabled}
                        title={
                          strictActive && appItem.enabled
                            ? 'Locked during Strict Lockdown'
                            : appItem.enabled
                              ? 'Disable rule'
                              : 'Enable rule'
                        }
                        onClick={() => void onUpdateApp(appItem.id, { enabled: !appItem.enabled })}
                      />
                    </div>
                  </div>

                  {appItem.enabled && (
                    <>
                      {hasCap && (
                        <div className="guard-budget-wrap">
                          <div className="row-between guard-budget-meta">
                            <span>Daily budget</span>
                            <span className={`tabular ${isOverLimit ? 'guard-budget-over' : ''}`}>
                              {formatDurationCompact(appItem.usedSecondsToday)} /{' '}
                              {formatDurationLabel(appItem.dailyLimitMinutes ?? 0)}
                            </span>
                          </div>
                          <div className="progress-bar">
                            <div
                              className={`progress-bar-fill ${usedPct >= 100 ? 'danger' : usedPct >= 75 ? 'warn' : ''}`}
                              style={{ width: `${usedPct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="guard-limit-rail">
                        {APP_LIMIT_OPTIONS.map(opt => {
                          const active = appItem.dailyLimitMinutes === opt.value;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              disabled={strictActive}
                              className={`guard-limit-pill ${active ? (opt.danger ? 'active danger' : 'active') : ''}`}
                              onClick={() =>
                                void onUpdateApp(appItem.id, {
                                  dailyLimitMinutes: opt.value,
                                  ...(opt.value === null ? { blockDuringFocus: true } : {}),
                                })
                              }
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {hasCap && (
                        <button
                          type="button"
                          disabled={strictActive}
                          className={`guard-focus-toggle ${appItem.blockDuringFocus ? 'active' : ''}`}
                          onClick={() =>
                            void onUpdateApp(appItem.id, {
                              blockDuringFocus: !appItem.blockDuringFocus,
                            })
                          }
                        >
                          <Shield size={10} />
                          <span>Also block during Focus sessions</span>
                          <span className="guard-focus-state">
                            {appItem.blockDuringFocus ? 'On' : 'Off'}
                          </span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>

      {/* TAB GUARD + OS HOSTS FOOTER STRIP */}
      {state.guardedSites.length > 0 && (
        <div className="guard-strip">
          <div className="guard-strip-left">
            <ShieldCheck size={13} color="#2dd4a0" />
            <div className="guard-strip-text">
              <span className="guard-strip-title">
                {state.settings.hostsBlockingSynced
                  ? 'Tab Guard + OS Hosts Active'
                  : 'Tab Guard Active'}
              </span>
              <span className="guard-strip-sub">
                {state.settings.hostsBlockingSynced
                  ? 'Blocked sites synced to Windows hosts'
                  : 'Zero-admin browser guard · optional OS hosts sync'}
              </span>
            </div>
          </div>

          <div className="guard-strip-actions">
            <button
              type="button"
              className={`guard-mini-btn ${state.settings.hostsBlockingSynced ? 'synced' : ''}`}
              disabled={syncingHosts || enabledSitesCount === 0}
              title="Write enabled sites to Windows hosts file for full OS-level network blocking (prompts UAC)"
              onClick={() => void handleSyncHosts('apply')}
            >
              {syncingHosts ? (
                <Loader2 size={10} className="spin" />
              ) : state.settings.hostsBlockingSynced ? (
                <Check size={10} strokeWidth={2.5} />
              ) : (
                <Shield size={10} />
              )}
              {syncingHosts
                ? 'Syncing'
                : state.settings.hostsBlockingSynced
                  ? 'Re-sync'
                  : 'OS Hosts'}
            </button>
            {state.settings.hostsBlockingSynced && (
              <button
                type="button"
                className="guard-mini-btn danger"
                disabled={syncingHosts}
                title="Remove Focused entries from Windows hosts file"
                onClick={() => void handleSyncHosts('clear')}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* COLLAPSIBLE RECENT BLOCKS */}
      {state.recentBlocks.length > 0 && (
        <div className="guard-recent-wrap">
          <button
            type="button"
            className="guard-recent-toggle"
            onClick={() => setRecentOpen(v => !v)}
          >
            <span className="guard-recent-left">
              {recentOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <span>Recent blocks</span>
            </span>
            <span className="tabular guard-recent-count">{state.recentBlocks.length}</span>
          </button>

          {recentOpen && (
            <div className="surface-group">
              {state.recentBlocks.slice(0, 6).map(b => (
                <div key={b.id} className="list-line">
                  <div className="guard-item-info">
                    <div style={{ fontSize: 12, fontWeight: 550, color: '#fb7185' }}>
                      {b.appName}
                    </div>
                    <div className="guard-item-sub">{b.reason}</div>
                  </div>
                  <span className="guard-item-sub tabular">{formatTimeOfDay(b.timestamp)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* EMERGENCY OVERRIDE MODAL */}
      {overrideOpen && (
        <div className="overlay-backdrop" onClick={() => setOverrideOpen(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div className="row-between">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fb7185' }}>
                <AlertTriangle size={16} />
                <strong style={{ fontSize: 13.5 }}>Break Strict Lockdown?</strong>
              </div>
              <button type="button" className="icon-btn" onClick={() => setOverrideOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <p className="muted" style={{ lineHeight: 1.5 }}>
              Wait out the 20s cooldown and type{' '}
              <strong style={{ color: '#f3f4f6' }}>{OVERRIDE_PHRASE}</strong> to unlock early.
            </p>
            <input
              className="text-input"
              placeholder={OVERRIDE_PHRASE}
              value={overrideInput}
              onChange={e => setOverrideInput(e.target.value)}
            />
            <div className="row-between">
              <button type="button" className="btn" onClick={() => setOverrideOpen(false)}>
                Stay Focused
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={
                  overrideCountdown > 0 || overrideInput.trim().toLowerCase() !== OVERRIDE_PHRASE
                }
                onClick={() => {
                  void onStopLockdown(true).then(() => {
                    setOverrideOpen(false);
                    return undefined;
                  });
                }}
              >
                {overrideCountdown > 0 ? `Wait ${String(overrideCountdown)}s` : 'Unlock Now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
