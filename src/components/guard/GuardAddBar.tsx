import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { AppWindow, Globe, Plus, Shield } from 'lucide-react';
import type { AddGuardedAppPayload, RunningProcessInfo } from '../../../shared/types';
import { looksLikeWebsite } from '../../utils/guardInput';
import {
  GUARD_PRESETS,
  type GuardPreset,
  type GuardResolution,
  presetToResolution,
  resolveGuardQuery,
} from '../../utils/guardPresets';
import { OpenAppsPopover } from './OpenAppsPopover';

function GuardPresetChips({
  presets,
  onSelect,
}: {
  presets: GuardPreset[];
  onSelect: (preset: GuardPreset) => Promise<boolean>;
}) {
  if (presets.length === 0) return null;

  return (
    <div className="guard-presets-row">
      {presets.slice(0, 6).map(preset => (
        <button
          key={preset.kind === 'site' ? preset.domain : preset.processName}
          type="button"
          className="guard-quick-chip"
          onClick={() => onSelect(preset)}
        >
          <Plus size={10} />
          {preset.name}
        </button>
      ))}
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
    pickerRef.current?.querySelector('input')?.focus();
  }, []);

  useEffect(() => {
    if (!openAppsOpen) return undefined;

    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && e.target instanceof Node && !pickerRef.current.contains(e.target)) {
        setOpenAppsOpen(false);
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpenAppsOpen(false);
        pickerRef.current?.querySelector('input')?.focus();
      }
    };

    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);

    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [openAppsOpen]);

  const submitResolution = (res: GuardResolution): Promise<boolean> =>
    res.kind === 'site' ? onAddSite(res.payload) : onAddApp(res.payload);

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

    if (await submitResolution(resolveGuardQuery(raw, runningApps))) {
      setQuery('');
      setOpenAppsOpen(false);
    }
  };

  const availablePresets = GUARD_PRESETS.filter(p =>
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
            placeholder="Website or app name"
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

      <GuardPresetChips
        presets={availablePresets}
        onSelect={preset => submitResolution(presetToResolution(preset))}
      />
    </>
  );
}
