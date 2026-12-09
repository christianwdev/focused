import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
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
  const [lockDuration, setLockDuration] = useState(state.lockdown.durationMinutes || 60);
  const [strictMode, setStrictMode] = useState(state.lockdown.strictMode);
  const [nowMs, setNowMs] = useState(Date.now());
  const [syncingHosts, setSyncingHosts] = useState(false);

  const [showAddApp, setShowAddApp] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customExe, setCustomExe] = useState('');
  const [customLimit, setCustomLimit] = useState<string>('30');
  const [runningApps, setRunningApps] = useState<RunningProcessInfo[]>([]);
  const [scanning, setScanning] = useState(false);

  const [newDomain, setNewDomain] = useState('');

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideCountdown, setOverrideCountdown] = useState(20);
  const [overrideInput, setOverrideInput] = useState('');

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

  const lockdownRemainingSec =
    state.lockdown.active && state.lockdown.endsAt
      ? Math.max(0, Math.ceil((new Date(state.lockdown.endsAt).getTime() - nowMs) / 1000))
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

  const handleCustomAddApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customExe.trim()) return;
    const parsedLimit = customLimit === 'none' ? null : Number(customLimit);
    const ok = await onAddApp({
      name: customName.trim() || customExe.replace(/\.exe$/i, ''),
      processName: customExe.trim(),
      dailyLimitMinutes: Number.isNaN(parsedLimit) ? 30 : parsedLimit,
      blockDuringFocus: true,
    });
    if (ok) {
      setCustomName('');
      setCustomExe('');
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

  const handleSyncHosts = async (mode: 'apply' | 'clear') => {
    setSyncingHosts(true);
    try {
      await onSyncHosts(mode);
    } finally {
      setSyncingHosts(false);
    }
  };

  const existingProcesses = new Set(state.guardedApps.map(a => a.processName));
  const enabledSitesCount = state.guardedSites.filter(s => s.enabled).length;
  const enabledAppsCount = state.guardedApps.filter(a => a.enabled).length;

  return (
    <>
      {state.lockdown.active ? (
        <div className="lockdown-active-box">
          <div className="row-between">
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <ShieldAlert size={18} color="#fb7185" />
              <div>
                <div style={{ fontWeight: 650, fontSize: 13, color: '#ffe4e6' }}>
                  Hard Lockdown Active
                </div>
                <div className="muted" style={{ fontSize: 11 }}>
                  {strictActive
                    ? 'Strict Mode · Rules & quit locked'
                    : 'All enabled apps & sites blocked'}
                </div>
              </div>
            </div>
            <span className="tabular" style={{ fontSize: 17, fontWeight: 700, color: '#fb7185' }}>
              {formatClock(lockdownRemainingSec)}
            </span>
          </div>

          <div className="row-between">
            <span className="muted" style={{ fontSize: 11 }}>
              Ends {state.lockdown.endsAt ? formatTimeOfDay(state.lockdown.endsAt) : '--'}
            </span>
            {strictActive ? (
              <button className="btn btn-sm btn-danger-soft" onClick={() => setOverrideOpen(true)}>
                <AlertTriangle size={11} />
                Emergency Override
              </button>
            ) : (
              <button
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
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="row-between">
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Lock size={13} color="#fb7185" />
              <span style={{ fontWeight: 600, fontSize: 12.5 }}>Hard Lockdown</span>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              {LOCKDOWN_PRESETS.map(p => (
                <button
                  key={p.mins}
                  className={`chip danger ${lockDuration === p.mins ? 'active' : ''}`}
                  style={{ height: 22, padding: '0 8px' }}
                  onClick={() => setLockDuration(p.mins)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="row-between">
            <div>
              <div style={{ fontSize: 12, fontWeight: 500 }}>Strict Mode</div>
              <div className="muted" style={{ fontSize: 11 }}>
                20s cooldown + phrase required to unlock early
              </div>
            </div>
            <button
              className={`toggle danger ${strictMode ? 'on' : ''}`}
              onClick={() => setStrictMode(!strictMode)}
            />
          </div>

          <button
            className="btn btn-danger"
            onClick={() => void onStartLockdown(lockDuration, strictMode)}
          >
            <ShieldAlert size={13} />
            Lock Down for {lockDuration}m
          </button>
        </div>
      )}

      {/* Segmented Sites / Apps Switcher */}
      <div className="segmented-pill" style={{ width: '100%' }}>
        <button
          className={`seg-opt ${subTab === 'sites' ? 'active' : ''}`}
          onClick={() => setSubTab('sites')}
        >
          <Globe size={12} />
          Websites ({enabledSitesCount})
        </button>
        <button
          className={`seg-opt ${subTab === 'apps' ? 'active' : ''}`}
          onClick={() => setSubTab('apps')}
        >
          <AppWindow size={12} />
          Apps ({enabledAppsCount})
        </button>
      </div>

      {/* WEBSITES */}
      {subTab === 'sites' && (
        <>
          <div
            className="surface-card"
            style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
          >
            <div className="row-between">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={14} color="#2dd4a0" />
                <span style={{ fontSize: 12, fontWeight: 600 }}>Tab Guard Active</span>
              </div>
              <span className="badge-safe">Zero Admin</span>
            </div>
            <div className="muted" style={{ fontSize: 11, lineHeight: 1.45 }}>
              Auto-minimizes browsers hitting blocked sites without closing work tabs. Sync hosts
              below for full OS network blocking.
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="btn btn-sm btn-primary"
                style={{ flex: 1 }}
                disabled={syncingHosts || enabledSitesCount === 0}
                onClick={() => void handleSyncHosts('apply')}
              >
                {syncingHosts
                  ? 'Syncing...'
                  : state.settings.hostsBlockingSynced
                    ? 'Re-sync Hosts Block'
                    : 'Apply Network Hosts Block'}
              </button>
              {state.settings.hostsBlockingSynced && (
                <button
                  className="btn btn-sm btn-danger-soft"
                  disabled={syncingHosts}
                  onClick={() => void handleSyncHosts('clear')}
                >
                  Clear Hosts
                </button>
              )}
            </div>
          </div>

          <form onSubmit={e => void handleAddSite(e)} style={{ display: 'flex', gap: 6 }}>
            <input
              className="text-input"
              style={{ flex: 1 }}
              placeholder="Add domain (e.g. instagram.com)"
              value={newDomain}
              onChange={e => setNewDomain(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={!newDomain.trim()}>
              <Plus size={13} />
              Add
            </button>
          </form>

          <div className="surface-group">
            {state.guardedSites.map(site => (
              <div key={site.id} className="guard-list-row">
                <div className="row-between">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontWeight: 550, fontSize: 13 }}>{site.name}</span>
                      {site.enabled && site.alwaysBlock && (
                        <span className="badge-locked">24/7</span>
                      )}
                    </div>
                    <div className="muted tabular" style={{ fontSize: 10.5 }}>
                      {site.domains[0]}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <button
                      className={`toggle ${site.enabled ? 'on' : ''}`}
                      onClick={() => void onUpdateSite(site.id, { enabled: !site.enabled })}
                    />
                    <button
                      className="icon-btn danger"
                      onClick={() => void onDeleteSite(site.id)}
                      title="Remove site"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {site.enabled && (
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button
                      className={`chip mint ${!site.alwaysBlock ? 'active' : ''}`}
                      onClick={() =>
                        void onUpdateSite(site.id, { alwaysBlock: false, blockDuringFocus: true })
                      }
                    >
                      Focus & Lockdown
                    </button>
                    <button
                      className={`chip danger ${site.alwaysBlock ? 'active' : ''}`}
                      onClick={() => void onUpdateSite(site.id, { alwaysBlock: true })}
                    >
                      Always Block
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {/* APPS */}
      {subTab === 'apps' && (
        <>
          <div className="section-label">
            <span>Windows Process Guard</span>
            <button
              className="btn btn-sm"
              onClick={() => {
                const next = !showAddApp;
                setShowAddApp(next);
                if (next && runningApps.length === 0) void handleScanRunning();
              }}
            >
              <Plus size={11} />
              {showAddApp ? 'Close' : 'Add App'}
            </button>
          </div>

          {showAddApp && (
            <div
              className="surface-card"
              style={{ display: 'flex', flexDirection: 'column', gap: 9 }}
            >
              <div className="row-between">
                <span style={{ fontSize: 12, fontWeight: 600 }}>Open Windows Apps</span>
                <button
                  className="btn btn-sm"
                  onClick={() => void handleScanRunning()}
                  disabled={scanning}
                >
                  <RefreshCw size={11} />
                  {scanning ? 'Scanning...' : 'Refresh'}
                </button>
              </div>

              {runningApps.length > 0 && (
                <div className="surface-group" style={{ maxHeight: 132, overflowY: 'auto' }}>
                  {runningApps.map(proc => {
                    const alreadyAdded = existingProcesses.has(proc.processName);
                    return (
                      <div
                        key={proc.processName}
                        className="list-line"
                        style={{ padding: '6px 9px' }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 550 }}>
                            {proc.displayName}{' '}
                            <span className="muted tabular" style={{ fontSize: 10.5 }}>
                              {proc.processName}
                            </span>
                          </div>
                        </div>
                        <button
                          className="btn btn-sm btn-primary"
                          disabled={alreadyAdded}
                          onClick={() =>
                            void onAddApp({
                              name: proc.displayName,
                              processName: proc.processName,
                              dailyLimitMinutes: 30,
                              blockDuringFocus: true,
                            })
                          }
                        >
                          {alreadyAdded ? 'Added' : 'Guard'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {QUICK_APP_PRESETS.filter(p => !existingProcesses.has(p.processName)).map(p => (
                  <button
                    key={p.processName}
                    className="chip"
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
                    + {p.name}
                  </button>
                ))}
              </div>

              <form
                onSubmit={e => void handleCustomAddApp(e)}
                style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <input
                    className="text-input"
                    placeholder="Label"
                    value={customName}
                    onChange={e => setCustomName(e.target.value)}
                  />
                  <input
                    className="text-input"
                    placeholder="process.exe"
                    value={customExe}
                    onChange={e => setCustomExe(e.target.value)}
                  />
                </div>
                <div className="row-between">
                  <select
                    className="select-input"
                    style={{ flex: 1 }}
                    value={customLimit}
                    onChange={e => setCustomLimit(e.target.value)}
                  >
                    <option value="0">0m — Always blocked</option>
                    <option value="15">15m / day</option>
                    <option value="30">30m / day</option>
                    <option value="45">45m / day</option>
                    <option value="60">60m / day</option>
                    <option value="none">Focus / Lockdown only</option>
                  </select>
                  <button type="submit" className="btn btn-primary" disabled={!customExe.trim()}>
                    Add
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="surface-group">
            {state.guardedApps.map(appItem => {
              const hasCap = appItem.dailyLimitMinutes !== null && appItem.dailyLimitMinutes > 0;
              const limitSec = hasCap ? (appItem.dailyLimitMinutes ?? 0) * 60 : 0;
              const usedPct = hasCap
                ? Math.min(100, (appItem.usedSecondsToday / limitSec) * 100)
                : 0;
              const isOverLimit = hasCap && appItem.usedSecondsToday >= limitSec;
              const isAlwaysBlocked = appItem.dailyLimitMinutes === 0;

              return (
                <div key={appItem.id} className="guard-list-row">
                  <div className="row-between">
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                      >
                        <span style={{ fontWeight: 550, fontSize: 13 }}>{appItem.name}</span>
                        {appItem.safeNote && (
                          <span className="badge-safe">
                            <ShieldCheck size={9} />
                            Vanguard Safe
                          </span>
                        )}
                        {appItem.isRunningNow && <span className="badge-open">OPEN</span>}
                        {appItem.enabled && (isOverLimit || isAlwaysBlocked) && (
                          <span className="badge-locked">LOCKED</span>
                        )}
                      </div>
                      <div className="muted tabular" style={{ fontSize: 10.5 }}>
                        {appItem.processName}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <button
                        className={`toggle ${appItem.enabled ? 'on' : ''}`}
                        onClick={() => void onUpdateApp(appItem.id, { enabled: !appItem.enabled })}
                      />
                      <button
                        className="icon-btn danger"
                        onClick={() => void onDeleteApp(appItem.id)}
                        title="Remove app"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {appItem.safeNote && (
                    <div className="muted" style={{ fontSize: 10.5, color: '#86efac' }}>
                      {appItem.safeNote}
                    </div>
                  )}

                  {hasCap && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div className="row-between" style={{ fontSize: 10.5 }}>
                        <span className="muted">Daily budget</span>
                        <span
                          className="tabular"
                          style={{ color: isOverLimit ? '#fb7185' : '#9ca3af' }}
                        >
                          {formatDurationCompact(appItem.usedSecondsToday)} /{' '}
                          {appItem.dailyLimitMinutes}m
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

                  <div className="row-between" style={{ flexWrap: 'wrap' }}>
                    <select
                      className="select-input"
                      style={{ padding: '3px 7px', fontSize: 11 }}
                      value={
                        appItem.dailyLimitMinutes === null
                          ? 'none'
                          : String(appItem.dailyLimitMinutes)
                      }
                      onChange={e => {
                        const val = e.target.value === 'none' ? null : Number(e.target.value);
                        void onUpdateApp(appItem.id, { dailyLimitMinutes: val });
                      }}
                    >
                      <option value="0">0m (Always blocked)</option>
                      <option value="15">15m / day</option>
                      <option value="30">30m / day</option>
                      <option value="45">45m / day</option>
                      <option value="60">60m / day</option>
                      <option value="120">2h / day</option>
                      <option value="none">Focus / Lockdown only</option>
                    </select>

                    <button
                      className={`chip mint ${appItem.blockDuringFocus ? 'active' : ''}`}
                      onClick={() =>
                        void onUpdateApp(appItem.id, {
                          blockDuringFocus: !appItem.blockDuringFocus,
                        })
                      }
                    >
                      <Shield size={10} />
                      Block in Focus
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {state.recentBlocks.length > 0 && (
        <>
          <div className="section-label">
            <span>Recent blocks</span>
            <span className="tabular">{state.recentBlocks.length}</span>
          </div>
          <div className="surface-group">
            {state.recentBlocks.slice(0, 5).map(b => (
              <div key={b.id} className="list-line">
                <div>
                  <div style={{ fontSize: 12, fontWeight: 550, color: '#fb7185' }}>{b.appName}</div>
                  <div className="muted" style={{ fontSize: 10.5 }}>
                    {b.reason}
                  </div>
                </div>
                <span className="muted tabular" style={{ fontSize: 10.5 }}>
                  {formatTimeOfDay(b.timestamp)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {overrideOpen && (
        <div className="overlay-backdrop">
          <div className="modal-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fb7185' }}>
              <AlertTriangle size={17} />
              <strong style={{ fontSize: 13.5 }}>Break Strict Lockdown?</strong>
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
              <button className="btn" onClick={() => setOverrideOpen(false)}>
                Stay Locked In
              </button>
              <button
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
                {overrideCountdown > 0 ? `Wait ${overrideCountdown}s` : 'Unlock Now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
