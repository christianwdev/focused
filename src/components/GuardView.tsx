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
  Search,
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
  { label: 'Focus', value: null },
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '1h', value: 60 },
  { label: 'Always', value: 0, danger: true },
];

const QUICK_SITE_PRESETS = [
  { name: 'X / Twitter', domain: 'x.com' },
  { name: 'YouTube', domain: 'youtube.com' },
  { name: 'Reddit', domain: 'reddit.com' },
  { name: 'Instagram', domain: 'instagram.com' },
  { name: 'TikTok', domain: 'tiktok.com' },
  { name: 'Twitch', domain: 'twitch.tv' },
];

const QUICK_APP_PRESETS = [
  {
    name: 'Riot Client',
    processName: 'riotclientux.exe',
    extraProcesses: ['riotclientservices.exe', 'leagueclientux.exe', 'leagueclient.exe'],
    skipIfRunning: ['valorant-win64-shipping.exe', 'league of legends.exe'],
    safeNote: 'Safe launcher block — never touches Vanguard (vgc) and skips active matches.',
    limit: 30,
  },
  { name: 'Discord', processName: 'discord.exe', limit: 45 },
  { name: 'Steam', processName: 'steam.exe', limit: 30 },
  { name: 'Telegram', processName: 'telegram.exe', limit: 30 },
  { name: 'Spotify', processName: 'spotify.exe', limit: 60 },
  { name: 'Epic Games', processName: 'epicgameslauncher.exe', limit: 0 },
];

const OVERRIDE_PHRASE = 'i choose to break focus';

function formatDurationLabel(mins: number): string {
  if (mins >= 60 && mins % 60 === 0) return `${String(mins / 60)}h`;
  return `${String(mins)}m`;
}

function appRulePillLabel(appItem: GuardedApp): string {
  if (appItem.dailyLimitMinutes === 0) return 'Always';
  if (appItem.dailyLimitMinutes === null) return 'Focus';
  return `${formatDurationLabel(appItem.dailyLimitMinutes)}/d`;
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
  const [subTab, setSubTab] = useState<'sites' | 'apps'>('sites');
  const [lockdownConfigOpen, setLockdownConfigOpen] = useState(false);
  const [lockDuration, setLockDuration] = useState(state.lockdown.durationMinutes || 60);
  const [strictMode, setStrictMode] = useState(state.lockdown.strictMode);
  const [nowMs, setNowMs] = useState(Date.now());
  const [syncingHosts, setSyncingHosts] = useState(false);

  const [newDomain, setNewDomain] = useState('');
  const [appQuery, setAppQuery] = useState('');
  const [appPickerOpen, setAppPickerOpen] = useState(false);
  const [runningApps, setRunningApps] = useState<RunningProcessInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [expandedAppId, setExpandedAppId] = useState<string | null>(null);
  const [recentOpen, setRecentOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideCountdown, setOverrideCountdown] = useState(20);
  const [overrideInput, setOverrideInput] = useState('');

  const appPickerRef = useRef<HTMLDivElement | null>(null);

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
    if (!appPickerOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (
        appPickerRef.current &&
        e.target instanceof Node &&
        !appPickerRef.current.contains(e.target)
      ) {
        setAppPickerOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAppPickerOpen(false);
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [appPickerOpen]);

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

  const handleAddSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    const ok = await onAddSite({
      name: '',
      domain: newDomain.trim(),
      alwaysBlock: false,
    });
    if (ok) setNewDomain('');
  };

  const handleAddTypedApp = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = appQuery.trim();
    if (!raw) return;

    const lower = raw.toLowerCase();
    const matchedPreset = QUICK_APP_PRESETS.find(
      p => p.name.toLowerCase() === lower || p.processName.toLowerCase() === lower,
    );
    if (matchedPreset) {
      const ok = await onAddApp({
        name: matchedPreset.name,
        processName: matchedPreset.processName,
        extraProcesses: matchedPreset.extraProcesses,
        skipIfRunning: matchedPreset.skipIfRunning,
        safeNote: matchedPreset.safeNote,
        dailyLimitMinutes: matchedPreset.limit,
        blockDuringFocus: true,
      });
      if (ok) {
        setAppQuery('');
        setAppPickerOpen(false);
      }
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
        setAppQuery('');
        setAppPickerOpen(false);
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
      setAppQuery('');
      setAppPickerOpen(false);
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

  const handleBulkSites = async (enable: boolean) => {
    setBulkBusy(true);
    try {
      for (const site of state.guardedSites) {
        if (site.enabled !== enable) {
          await onUpdateSite(site.id, { enabled: enable });
        }
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkApps = async (enable: boolean) => {
    setBulkBusy(true);
    try {
      for (const appItem of state.guardedApps) {
        if (appItem.enabled !== enable) {
          await onUpdateApp(appItem.id, { enabled: enable });
        }
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const existingProcesses = new Set(state.guardedApps.map(a => a.processName.toLowerCase()));
  const existingDomains = new Set(
    state.guardedSites.flatMap(s => s.domains.map(d => d.toLowerCase())),
  );
  const enabledSitesCount = state.guardedSites.filter(s => s.enabled).length;
  const enabledAppsCount = state.guardedApps.filter(a => a.enabled).length;
  const totalEnabled = enabledSitesCount + enabledAppsCount;

  const availableSitePresets = QUICK_SITE_PRESETS.filter(
    p => !existingDomains.has(p.domain.toLowerCase()),
  );
  const availableAppPresets = QUICK_APP_PRESETS.filter(
    p => !existingProcesses.has(p.processName.toLowerCase()),
  );

  const normalizedQuery = appQuery.trim().toLowerCase();
  const filteredRunningApps = runningApps.filter(proc => {
    if (existingProcesses.has(proc.processName.toLowerCase())) return false;
    if (!normalizedQuery) return true;
    return (
      proc.displayName.toLowerCase().includes(normalizedQuery) ||
      proc.processName.toLowerCase().includes(normalizedQuery)
    );
  });

  const handleStartLockdownClick = async () => {
    if (totalEnabled === 0) {
      onError('Enable at least one website or app rule below before starting Lockdown.');
      return;
    }
    await onStartLockdown(lockDuration, strictMode);
  };

  return (
    <>
      {/* HARD LOCKDOWN BAR */}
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

      {/* SEGMENTED SITES / APPS SWITCHER */}
      <div className="segmented-pill">
        <button
          type="button"
          className={`seg-opt ${subTab === 'sites' ? 'active' : ''}`}
          onClick={() => setSubTab('sites')}
        >
          <Globe size={12} />
          <span>Websites</span>
          {enabledSitesCount > 0 && <span className="seg-badge">{enabledSitesCount}</span>}
        </button>
        <button
          type="button"
          className={`seg-opt ${subTab === 'apps' ? 'active' : ''}`}
          onClick={() => setSubTab('apps')}
        >
          <AppWindow size={12} />
          <span>Apps</span>
          {enabledAppsCount > 0 && <span className="seg-badge">{enabledAppsCount}</span>}
        </button>
      </div>

      {/* WEBSITES TAB */}
      {subTab === 'sites' && (
        <>
          <form onSubmit={e => void handleAddSite(e)} className="guard-add-bar">
            <Globe size={13} className="guard-add-icon" />
            <input
              className="guard-add-input"
              placeholder="Block a website (e.g. instagram.com)"
              value={newDomain}
              onChange={e => setNewDomain(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-sm btn-primary guard-add-submit"
              disabled={!newDomain.trim()}
            >
              <Plus size={12} />
              Add
            </button>
          </form>

          {availableSitePresets.length > 0 && (
            <div className="guard-presets-row">
              {availableSitePresets.slice(0, 5).map(p => (
                <button
                  key={p.domain}
                  type="button"
                  className="guard-quick-chip"
                  onClick={() =>
                    void onAddSite({ name: p.name, domain: p.domain, alwaysBlock: false })
                  }
                >
                  <Plus size={10} />
                  {p.name}
                </button>
              ))}
            </div>
          )}

          {state.guardedSites.length > 0 && (
            <div className="guard-list-header">
              <span>
                {enabledSitesCount} of {state.guardedSites.length} active · tap pill to switch mode
              </span>
              {!strictActive && (
                <button
                  type="button"
                  className="guard-bulk-btn"
                  disabled={bulkBusy}
                  onClick={() =>
                    void handleBulkSites(enabledSitesCount < state.guardedSites.length)
                  }
                >
                  {enabledSitesCount < state.guardedSites.length ? 'Enable all' : 'Pause all'}
                </button>
              )}
            </div>
          )}

          <div className="surface-group">
            {state.guardedSites.length === 0 ? (
              <div className="empty-state">No websites guarded yet. Add a domain above.</div>
            ) : (
              state.guardedSites.map(site => (
                <div
                  key={site.id}
                  className={`guard-compact-row ${site.enabled ? 'is-enabled' : 'is-disabled'}`}
                >
                  <div className="guard-item-info">
                    <span className="guard-item-name">{site.name}</span>
                    <span className="guard-item-sub tabular">{site.domains[0]}</span>
                  </div>

                  <div className="guard-row-controls">
                    {!strictActive && (
                      <button
                        type="button"
                        className="icon-btn danger guard-del-btn"
                        onClick={() => void onDeleteSite(site.id)}
                        title="Remove site"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}

                    {site.enabled && (
                      <button
                        type="button"
                        disabled={strictActive}
                        className={`guard-inline-pill ${site.alwaysBlock ? 'danger' : 'mint'}`}
                        title={
                          site.alwaysBlock
                            ? 'Blocking 24/7 — click to switch to Focus & Lockdown only'
                            : 'Blocking during Focus & Lockdown — click to switch to Always Block'
                        }
                        onClick={() =>
                          void onUpdateSite(site.id, {
                            alwaysBlock: !site.alwaysBlock,
                            blockDuringFocus: true,
                          })
                        }
                      >
                        {site.alwaysBlock ? <Lock size={9} /> : <Clock size={9} />}
                        {site.alwaysBlock ? 'Always' : 'Focus'}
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
              ))
            )}
          </div>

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
                    ? 'Network-level blocking synced to Windows hosts'
                    : 'Zero-admin browser guard · sync OS hosts for deeper blocking'}
                </span>
              </div>
            </div>

            <div className="guard-strip-actions">
              <button
                type="button"
                className={`guard-mini-btn ${state.settings.hostsBlockingSynced ? 'synced' : ''}`}
                disabled={syncingHosts || enabledSitesCount === 0}
                title="Write enabled sites to Windows hosts file for OS-level network blocking (prompts UAC)"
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
        </>
      )}

      {/* APPS TAB */}
      {subTab === 'apps' && (
        <>
          <div className="guard-picker-wrap" ref={appPickerRef}>
            <form onSubmit={e => void handleAddTypedApp(e)} className="guard-add-bar">
              <Search size={13} className="guard-add-icon" />
              <input
                className="guard-add-input"
                placeholder="Pick open app or type process.exe..."
                value={appQuery}
                onFocus={() => {
                  setAppPickerOpen(true);
                  if (runningApps.length === 0) void handleScanRunning();
                }}
                onChange={e => {
                  setAppQuery(e.target.value);
                  setAppPickerOpen(true);
                }}
              />
              {appQuery.trim() ? (
                <button type="submit" className="btn btn-sm btn-primary guard-add-submit">
                  <Plus size={12} />
                  Add
                </button>
              ) : (
                <button
                  type="button"
                  className="guard-mini-btn"
                  title="Scan currently open Windows apps"
                  onClick={() => {
                    setAppPickerOpen(true);
                    void handleScanRunning();
                  }}
                >
                  <RefreshCw size={10} className={scanning ? 'spin' : ''} />
                  {scanning ? 'Scanning' : 'Open apps'}
                </button>
              )}
            </form>

            {appPickerOpen && (
              <div className="guard-picker-popover">
                <div className="guard-picker-head">
                  <span>Open Windows Apps</span>
                  <button
                    type="button"
                    className="guard-picker-close"
                    onClick={() => setAppPickerOpen(false)}
                  >
                    <X size={12} />
                  </button>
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
                              setAppQuery('');
                              setAppPickerOpen(false);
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
                          Guard
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="guard-drawer-empty">
                    {scanning
                      ? 'Scanning running apps...'
                      : appQuery.trim()
                        ? `Press Enter to add "${appQuery.trim()}"`
                        : 'All open apps are already in your list.'}
                  </div>
                )}
              </div>
            )}
          </div>

          {availableAppPresets.length > 0 && (
            <div className="guard-presets-row">
              {availableAppPresets.map(p => (
                <button
                  key={p.processName}
                  type="button"
                  className="guard-quick-chip"
                  onClick={() =>
                    void onAddApp({
                      name: p.name,
                      processName: p.processName,
                      extraProcesses: p.extraProcesses,
                      skipIfRunning: p.skipIfRunning,
                      safeNote: p.safeNote,
                      dailyLimitMinutes: p.limit,
                      blockDuringFocus: true,
                    })
                  }
                >
                  <Plus size={10} />
                  {p.name}
                </button>
              ))}
            </div>
          )}

          {state.guardedApps.length > 0 && (
            <div className="guard-list-header">
              <span>
                {enabledAppsCount} of {state.guardedApps.length} active · tap pill to set limit
              </span>
              {!strictActive && (
                <button
                  type="button"
                  className="guard-bulk-btn"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkApps(enabledAppsCount < state.guardedApps.length)}
                >
                  {enabledAppsCount < state.guardedApps.length ? 'Enable all' : 'Pause all'}
                </button>
              )}
            </div>
          )}

          <div className="surface-group">
            {state.guardedApps.length === 0 ? (
              <div className="empty-state">
                No apps guarded yet. Pick an open app or preset above.
              </div>
            ) : (
              state.guardedApps.map(appItem => {
                const hasCap = appItem.dailyLimitMinutes !== null && appItem.dailyLimitMinutes > 0;
                const limitSec = hasCap ? (appItem.dailyLimitMinutes ?? 0) * 60 : 0;
                const usedPct = hasCap
                  ? Math.min(100, (appItem.usedSecondsToday / limitSec) * 100)
                  : 0;
                const isOverLimit = hasCap && appItem.usedSecondsToday >= limitSec;
                const isAlwaysBlocked = appItem.dailyLimitMinutes === 0;
                const isExpanded = appItem.enabled && expandedAppId === appItem.id;

                return (
                  <div
                    key={appItem.id}
                    className={`guard-app-block ${appItem.enabled ? 'is-enabled' : 'is-disabled'}`}
                  >
                    <div className="guard-compact-row">
                      <div className="guard-item-info">
                        <div className="guard-item-title-row">
                          <span className="guard-item-name">{appItem.name}</span>
                          {appItem.safeNote && (
                            <span
                              className="badge-safe"
                              title={appItem.safeNote}
                              style={{ padding: '1px 5px' }}
                            >
                              <ShieldCheck size={9} />
                              Safe
                            </span>
                          )}
                          {appItem.isRunningNow && <span className="badge-open">OPEN</span>}
                          {appItem.enabled && (isOverLimit || isAlwaysBlocked) && (
                            <span className="badge-locked">LOCKED</span>
                          )}
                        </div>
                        <div className="guard-item-sub tabular">
                          {hasCap && appItem.enabled ? (
                            <span className={isOverLimit ? 'guard-budget-over' : ''}>
                              {formatDurationCompact(appItem.usedSecondsToday)} /{' '}
                              {formatDurationLabel(appItem.dailyLimitMinutes ?? 0)} today
                            </span>
                          ) : (
                            appItem.processName
                          )}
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

                        {appItem.enabled && (
                          <button
                            type="button"
                            className={`guard-inline-pill ${
                              isAlwaysBlocked ? 'danger' : 'mint'
                            } ${isExpanded ? 'is-open' : ''}`}
                            title="Click to configure daily limit & focus rule"
                            onClick={() =>
                              setExpandedAppId(prev => (prev === appItem.id ? null : appItem.id))
                            }
                          >
                            {isAlwaysBlocked ? <Lock size={9} /> : <Clock size={9} />}
                            <span>{appRulePillLabel(appItem)}</span>
                            <ChevronDown
                              size={10}
                              style={{
                                transform: isExpanded ? 'rotate(180deg)' : undefined,
                                transition: 'transform 0.14s ease',
                              }}
                            />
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
                          onClick={() => {
                            const nextEnabled = !appItem.enabled;
                            if (!nextEnabled && expandedAppId === appItem.id) {
                              setExpandedAppId(null);
                            }
                            void onUpdateApp(appItem.id, { enabled: nextEnabled });
                          }}
                        />
                      </div>
                    </div>

                    {appItem.enabled && hasCap && (
                      <div className="guard-hairline-progress">
                        <div
                          className={`progress-bar-fill ${usedPct >= 100 ? 'danger' : usedPct >= 75 ? 'warn' : ''}`}
                          style={{ width: `${usedPct}%` }}
                        />
                      </div>
                    )}

                    {isExpanded && (
                      <div className="guard-app-config">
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

                        {appItem.safeNote && (
                          <div className="guard-safe-footnote">
                            <ShieldCheck size={10} />
                            <span>{appItem.safeNote}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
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
