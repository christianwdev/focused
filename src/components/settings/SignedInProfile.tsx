import { AlertCircle, Check, Loader2, LogOut, RefreshCw } from 'lucide-react';
import type { SyncConfig } from '../../../shared/types';
import type { SyncStatus } from '../../utils/syncClient';

function formatSyncedTime(iso: string | null): string {
  if (!iso) return 'Ready to sync';
  const dt = new Date(iso);

  if (Number.isNaN(dt.getTime())) return 'Synced recently';
  const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);

  if (diffSec < 15) return 'Synced just now';

  if (diffSec < 60) return `Synced ${String(diffSec)}s ago`;
  const diffMin = Math.floor(diffSec / 60);

  if (diffMin < 60) return `Synced ${String(diffMin)}m ago`;

  return `Synced ${dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

function getSyncSubline(syncStatus: SyncStatus, lastSyncedAt: string | null): string {
  if (syncStatus === 'syncing') return 'Syncing changes...';

  if (syncStatus === 'offline') return 'Offline · will retry automatically';

  return formatSyncedTime(lastSyncedAt);
}

function SyncStatusBadge({ status }: { status: SyncStatus }) {
  if (status === 'syncing') {
    return (
      <span className={`sync-pill ${status}`}>
        <Loader2 size={10} className="spin" />
        Syncing
      </span>
    );
  }

  if (status === 'synced') {
    return (
      <span className={`sync-pill ${status}`}>
        <Check size={10} strokeWidth={2.6} />
        Synced
      </span>
    );
  }

  return (
    <span className={`sync-pill ${status}`}>
      {status === 'offline' ? 'Offline' : 'Needs login'}
    </span>
  );
}

interface SignedInProfileProps {
  syncConfig: SyncConfig;
  syncStatus: SyncStatus;
  syncError: string | null;
  onSyncNow: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function SignedInProfile({
  syncConfig,
  syncStatus,
  syncError,
  onSyncNow,
  onSignOut,
}: SignedInProfileProps) {
  const userInitial = (syncConfig.email?.trim().charAt(0) || 'F').toUpperCase();

  return (
    <div className="account-panel">
      <div className="account-profile-card">
        <div className="account-avatar">{userInitial}</div>
        <div className="account-meta">
          <div className="account-email">{syncConfig.email ?? 'Signed in'}</div>
          <div className="account-subline">
            {getSyncSubline(syncStatus, syncConfig.lastSyncedAt)}
          </div>
        </div>
        <SyncStatusBadge status={syncStatus} />
      </div>

      {syncError && (
        <div className="auth-error-banner">
          <AlertCircle size={13} />
          <span>{syncError}</span>
        </div>
      )}

      <div className="account-actions-row">
        <button
          type="button"
          className="btn btn-primary account-primary-btn"
          disabled={syncStatus === 'syncing'}
          onClick={onSyncNow}
        >
          <RefreshCw size={12} className={syncStatus === 'syncing' ? 'spin' : ''} />
          {syncStatus === 'syncing' ? 'Syncing...' : 'Sync now'}
        </button>
        <button type="button" className="btn account-signout-btn" onClick={onSignOut}>
          <LogOut size={12} />
          Sign out
        </button>
      </div>
    </div>
  );
}
