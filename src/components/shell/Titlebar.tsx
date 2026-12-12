import { Square, Copy, Cloud, Lock, Minimize2, Minus, Pin, PinOff, Settings } from 'lucide-react';
import type { SyncConfig } from '../../../shared/types';
import type { SyncStatus } from '../../utils/syncClient';

interface TitlebarProps {
  maximized: boolean;
  onMaximize: () => void;
  locked: boolean;
  running: boolean;
  alwaysOnTop: boolean;
  syncConfig: SyncConfig | null;
  syncStatus: SyncStatus;
  onOpenAccount: () => void;
  onOpenSettings: () => void;
  onTogglePin: () => Promise<void>;
  onCompact: () => Promise<void>;
  onMinimizeToTray: () => Promise<void>;
}

function getBrandModeClass(locked: boolean, running: boolean): string {
  if (locked) return 'locked';

  if (running) return 'focus';

  return '';
}

function getSyncTitle(syncConfig: SyncConfig | null, syncStatus: SyncStatus): string {
  if (!syncConfig?.sessionToken) return 'Sign in to Cloud Sync';

  if (syncStatus === 'synced') return `Synced · ${syncConfig.email ?? 'account'}`;

  if (syncStatus === 'syncing') return 'Syncing...';

  return `Sync ${syncStatus}`;
}

function getSyncIconColor(
  syncConfig: SyncConfig | null,
  syncStatus: SyncStatus,
): string | undefined {
  if (!syncConfig?.sessionToken) return undefined;

  if (syncStatus === 'offline') return 'var(--amber)';

  if (syncStatus === 'synced') return 'var(--mint)';

  return undefined;
}

export function Titlebar({
  maximized,
  onMaximize,
  locked,
  running,
  alwaysOnTop,
  syncConfig,
  syncStatus,
  onOpenAccount,
  onOpenSettings,
  onTogglePin,
  onCompact,
  onMinimizeToTray,
}: TitlebarProps) {
  const isSynced = Boolean(syncConfig?.sessionToken && syncStatus === 'synced');

  return (
    <div className="titlebar">
      <div className="brand-wrap">
        <div className={`brand-mark ${getBrandModeClass(locked, running)}`}>
          <Lock size={10} strokeWidth={2.6} />
        </div>
        <span className="brand-title">Focused</span>
        {locked && (
          <span className="status-chip locked">
            <span className="live-dot" />
            Locked
          </span>
        )}
        {!locked && running && (
          <span className="status-chip focus">
            <span className="live-dot" />
            Focus
          </span>
        )}
      </div>

      <div className="titlebar-controls">
        <button
          type="button"
          className={`icon-btn ${isSynced ? 'active' : ''}`}
          onClick={onOpenAccount}
          title={getSyncTitle(syncConfig, syncStatus)}
        >
          <Cloud size={13} color={getSyncIconColor(syncConfig, syncStatus)} />
        </button>

        <button type="button" className="icon-btn" onClick={onOpenSettings} title="Settings">
          <Settings size={13} />
        </button>

        <button
          type="button"
          className={`icon-btn ${alwaysOnTop ? 'active' : ''}`}
          onClick={onTogglePin}
          title={alwaysOnTop ? 'Pinned on top' : 'Pin always on top'}
        >
          {alwaysOnTop ? <Pin size={13} /> : <PinOff size={13} />}
        </button>

        <span className="titlebar-sep" />

        <button
          type="button"
          className="icon-btn"
          onClick={onCompact}
          title="Compact mini-checklist"
        >
          <Minimize2 size={13} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onMinimizeToTray}
          title="Hide to system tray (keeps running)"
        >
          <Minus size={13} />
        </button>
        <button
          className="icon-btn"
          type="button"
          title={maximized ? 'Restore window' : 'Maximize window'}
          onClick={onMaximize}
        >
          {maximized ? <Copy size={12} /> : <Square size={12} />}
        </button>
      </div>
    </div>
  );
}
