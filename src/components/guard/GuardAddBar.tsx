import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { AppWindow, Globe, Plus, RefreshCw, Shield, X } from 'lucide-react';
import type { AddGuardedAppPayload, RunningProcessInfo } from '../../../shared/types';
import { looksLikeWebsite } from '../../utils/guardInput';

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

function findMatchingPreset(lowerQuery: string): QuickPreset | undefined {
  return QUICK_PRESETS.find(p =>
    p.kind === 'site'
      ? p.name.toLowerCase() === lowerQuery || p.domain.toLowerCase() === lowerQuery
      : p.name.toLowerCase() === lowerQuery || p.processName.toLowerCase() === lowerQuery,
  );
}

async function submitPreset(
  preset: QuickPreset,
  onAddApp: (payload: AddGuardedAppPayload) => Promise<boolean>,
  onAddSite: (payload: { name: string; domain: string; alwaysBlock?: boolean }) => Promise<boolean>,
): Promise<boolean> {
  if (preset.kind === 'site') {
    return onAddSite({ name: preset.name, domain: preset.domain, alwaysBlock: false });
  }

  return onAddApp({
    name: preset.name,
    processName: preset.processName,
    extraProcesses: preset.extraProcesses,
    skipIfRunning: preset.skipIfRunning,
    safeNote: preset.safeNote,
    dailyLimitMinutes: preset.limit,
    blockDuringFocus: true,
  });
}

async function submitUnifiedQuery(
  raw: string,
  runningApps: RunningProcessInfo[],
  onAddApp: (payload: AddGuardedAppPayload) => Promise<boolean>,
  onAddSite: (payload: { name: string; domain: string; alwaysBlock?: boolean }) => Promise<boolean>,
): Promise<boolean> {
  const lower = raw.toLowerCase();
  const preset = findMatchingPreset(lower);

  if (preset) return submitPreset(preset, onAddApp, onAddSite);

  const running = runningApps.find(
    r => r.displayName.toLowerCase() === lower || r.processName.toLowerCase() === lower,
  );

  if (running) {
    return onAddApp({
      name: running.displayName,
      processName: running.processName,
      dailyLimitMinutes: null,
      blockDuringFocus: true,
    });
  }

  if (looksLikeWebsite(raw)) {
    return onAddSite({ name: '', domain: raw, alwaysBlock: false });
  }

  return onAddApp({
    name: raw.replace(/\.exe$/i, ''),
    processName: raw,
    dailyLimitMinutes: null,
    blockDuringFocus: true,
  });
}

interface OpenAppsPopoverProps {
  apps: RunningProcessInfo[];
  scanning: boolean;
  onRefresh: () => Promise<void>;
  onPickApp: (proc: RunningProcessInfo) => Promise<void>;
  onClose: () => void;
}

function OpenAppsPopover({ apps, scanning, onRefresh, onPickApp, onClose }: OpenAppsPopoverProps) {
  return (
    <div className="guard-picker-popover">
      <div className="guard-picker-head">
        <span>Running Windows Apps</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className="guard-picker-close"
            onClick={onRefresh}
            disabled={scanning}
            title="Refresh open apps"
          >
            <RefreshCw size={11} className={scanning ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="guard-picker-close"
            aria-label="Close running apps popover"
            onClick={onClose}
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {apps.length > 0 ? (
        <div className="guard-running-list">
          {apps.map(proc => (
            <button
              key={proc.processName}
              type="button"
              className="guard-picker-item"
              onClick={() => onPickApp(proc)}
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
  );
}

interface GuardAddBarProps {
  existingProcesses: Set<string>;
  existingDomains: Set<string>;
  onError: (msg: string) => void;
  onGetRunningApps: () => Promise<RunningProcessInfo[]>;
  onAddApp: (payload: AddGuardedAppPayload) => Promise<boolean>;
  onAddSite: (payload: { name: string; domain: string; alwaysBlock?: boolean }) => Promise<boolean>;
}

export function GuardAddBar({
  existingProcesses,
  existingDomains,
  onError,
  onGetRunningApps,
  onAddApp,
  onAddSite,
}: GuardAddBarProps) {
  const [query, setQuery] = useState('');
  const [openAppsOpen, setOpenAppsOpen] = useState(false);
  const [runningApps, setRunningApps] = useState<RunningProcessInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);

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

  const scanRunning = async () => {
    setScanning(true);

    try {
      setRunningApps(await onGetRunningApps());
    } catch {
      onError('Could not scan running Windows apps.');
    } finally {
      setScanning(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = query.trim();

    if (!raw) return;

    if (await submitUnifiedQuery(raw, runningApps, onAddApp, onAddSite)) {
      setQuery('');
      setOpenAppsOpen(false);
    }
  };

  const availablePresets = QUICK_PRESETS.filter(p =>
    p.kind === 'site'
      ? !existingDomains.has(p.domain.toLowerCase())
      : !existingProcesses.has(p.processName.toLowerCase()),
  );

  const normQuery = query.trim().toLowerCase();

  const filteredRunning = runningApps.filter(proc => {
    if (existingProcesses.has(proc.processName.toLowerCase())) return false;

    if (!normQuery) return true;

    return (
      proc.displayName.toLowerCase().includes(normQuery) ||
      proc.processName.toLowerCase().includes(normQuery)
    );
  });

  return (
    <>
      <div className="guard-picker-wrap" ref={pickerRef}>
        <form onSubmit={handleSubmit} className="guard-add-bar">
          {looksLikeWebsite(query) ? (
            <Globe size={13} className="guard-add-icon" />
          ) : (
            <Shield size={13} className="guard-add-icon" />
          )}
          <input
            className="guard-add-input"
            aria-label="Website domain or app executable to block"
            placeholder="Block a site or app (x.com, discord.exe)..."
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {query.trim() ? (
            <button type="submit" className="btn btn-sm btn-primary guard-add-submit">
              <Plus size={12} />
              Add
            </button>
          ) : (
            <button
              type="button"
              className={`guard-mini-btn ${openAppsOpen ? 'active' : ''}`}
              title="Pick from currently open Windows apps"
              onClick={async () => {
                const next = !openAppsOpen;
                setOpenAppsOpen(next);

                if (next) await scanRunning();
              }}
            >
              <AppWindow size={10} />
              Open apps
            </button>
          )}
        </form>

        {openAppsOpen && (
          <OpenAppsPopover
            apps={filteredRunning}
            scanning={scanning}
            onRefresh={scanRunning}
            onClose={() => setOpenAppsOpen(false)}
            onPickApp={async proc => {
              const ok = await onAddApp({
                name: proc.displayName,
                processName: proc.processName,
                dailyLimitMinutes: null,
                blockDuringFocus: true,
              });

              if (ok) {
                setQuery('');
                setOpenAppsOpen(false);
              }
            }}
          />
        )}
      </div>

      {availablePresets.length > 0 && (
        <div className="guard-presets-row">
          {availablePresets.slice(0, 6).map(preset => (
            <button
              key={preset.kind === 'site' ? preset.domain : preset.processName}
              type="button"
              className="guard-quick-chip"
              onClick={() => submitPreset(preset, onAddApp, onAddSite)}
            >
              <Plus size={10} />
              {preset.name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
