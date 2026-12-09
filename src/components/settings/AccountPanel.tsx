import type React from 'react';
import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Cloud,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
} from 'lucide-react';
import type { SyncConfig } from '../../../shared/types';
import type { SyncStatus } from '../../utils/syncClient';

const DEFAULT_SYNC_SERVER = 'https://focused-api.christianw.dev';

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

const SyncStatusBadge: React.FC<{ status: SyncStatus }> = ({ status }) => {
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
};

interface SignedInProfileProps {
  syncConfig: SyncConfig;
  syncStatus: SyncStatus;
  syncError: string | null;
  onSyncNow: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const SignedInProfile: React.FC<SignedInProfileProps> = ({
  syncConfig,
  syncStatus,
  syncError,
  onSyncNow,
  onSignOut,
}) => {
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
          onClick={() => void onSyncNow()}
        >
          <RefreshCw size={12} className={syncStatus === 'syncing' ? 'spin' : ''} />
          {syncStatus === 'syncing' ? 'Syncing...' : 'Sync now'}
        </button>
        <button type="button" className="btn account-signout-btn" onClick={() => void onSignOut()}>
          <LogOut size={12} />
          Sign out
        </button>
      </div>
    </div>
  );
};

interface AccountPanelProps {
  syncConfig: SyncConfig | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  onAuth: (
    mode: 'login' | 'register',
    serverUrl: string,
    email: string,
    password: string,
  ) => Promise<string | null>;
  onSyncNow: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

interface AuthFormPanelProps {
  initialEmail: string;
  serverUrl: string;
  syncError: string | null;
  onAuth: (
    mode: 'login' | 'register',
    serverUrl: string,
    email: string,
    password: string,
  ) => Promise<string | null>;
}

const AuthFormPanel: React.FC<AuthFormPanelProps> = ({
  initialEmail,
  serverUrl,
  syncError,
  onAuth,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setBusy(true);
    setFormError(null);
    const err = await onAuth(authMode, serverUrl, email, password);
    setBusy(false);
    if (err) setFormError(err);
    else setPassword('');
  };

  const displayError = formError ?? syncError;

  return (
    <div className="auth-panel">
      <div className="auth-hero">
        <div className="auth-emblem">
          <Cloud size={17} strokeWidth={2.1} />
        </div>
        <div className="auth-hero-title">
          {authMode === 'login' ? 'Sign in to Focused' : 'Create your account'}
        </div>
        <div className="auth-hero-sub">
          Sync your tasks, focus sessions &amp; guards across devices
        </div>
      </div>

      <div className="segmented-pill">
        <button
          type="button"
          className={`seg-opt ${authMode === 'login' ? 'active' : ''}`}
          onClick={() => {
            setAuthMode('login');
            setFormError(null);
          }}
        >
          Sign in
        </button>
        <button
          type="button"
          className={`seg-opt ${authMode === 'register' ? 'active' : ''}`}
          onClick={() => {
            setAuthMode('register');
            setFormError(null);
          }}
        >
          Create account
        </button>
      </div>

      <form onSubmit={e => void handleAuthSubmit(e)} className="auth-form">
        <label className="auth-field">
          <span className="auth-field-icon">
            <Mail size={13} />
          </span>
          <input
            className="auth-input"
            type="email"
            autoComplete="email"
            placeholder="you@domain.com"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
          />
        </label>

        <label className="auth-field">
          <span className="auth-field-icon">
            <Lock size={13} />
          </span>
          <input
            className="auth-input"
            type={showPassword ? 'text' : 'password'}
            autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
            placeholder={authMode === 'register' ? 'Password (min 12 characters)' : 'Password'}
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
          />
          <button
            type="button"
            className="auth-eye-btn"
            onClick={() => setShowPassword(v => !v)}
            tabIndex={-1}
            title={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        </label>

        {displayError && (
          <div className="auth-error-banner">
            <AlertCircle size={13} />
            <span>{displayError}</span>
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary auth-submit-btn"
          disabled={busy || !email.trim() || !password}
        >
          {busy ? (
            <>
              <Loader2 size={13} className="spin" />
              Connecting...
            </>
          ) : (
            <>
              <span>{authMode === 'login' ? 'Sign in' : 'Create account'}</span>
              <ArrowRight size={13} />
            </>
          )}
        </button>
      </form>
    </div>
  );
};

export const AccountPanel: React.FC<AccountPanelProps> = ({
  syncConfig,
  syncStatus,
  syncError,
  onAuth,
  onSyncNow,
  onSignOut,
}) => {
  if (syncConfig?.sessionToken) {
    return (
      <SignedInProfile
        syncConfig={syncConfig}
        syncStatus={syncStatus}
        syncError={syncError}
        onSyncNow={onSyncNow}
        onSignOut={onSignOut}
      />
    );
  }

  return (
    <AuthFormPanel
      initialEmail={syncConfig?.email ?? ''}
      serverUrl={syncConfig?.serverUrl || DEFAULT_SYNC_SERVER}
      syncError={syncError}
      onAuth={onAuth}
    />
  );
};
