import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Cloud,
  Eye,
  EyeOff,
  FolderOpen,
  Globe,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Power,
  RefreshCw,
  Sliders,
  X,
} from 'lucide-react';
import type { AppSettings, SyncConfig } from '../../shared/types';
import type { SyncStatus } from '../utils/syncClient';

interface SettingsModalProps {
  initialTab: 'account' | 'general';
  settings: AppSettings;
  strictLockActive: boolean;
  syncConfig: SyncConfig | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  onClose: () => void;
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>;
  onOpenDataFolder: () => Promise<void>;
  onQuit: () => Promise<void>;
  onAuth: (
    mode: 'login' | 'register',
    serverUrl: string,
    email: string,
    password: string,
  ) => Promise<string | null>;
  onSyncNow: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

function formatHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl.replace(/^https?:\/\//, '') || 'focused-api.christianw.dev';
  }
}

function formatSyncedTime(iso: string | null): string {
  if (!iso) return 'Not synced yet';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Recently';
  const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 15) return 'Synced just now';
  if (diffSec < 60) return `Synced ${String(diffSec)}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Synced ${String(diffMin)}m ago`;
  return `Synced ${dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  initialTab,
  settings,
  strictLockActive,
  syncConfig,
  syncStatus,
  syncError,
  onClose,
  onUpdate,
  onOpenDataFolder,
  onQuit,
  onAuth,
  onSyncNow,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState<'account' | 'general'>(initialTab);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [serverUrl, setServerUrl] = useState(
    syncConfig?.serverUrl ?? 'https://focused-api.christianw.dev',
  );
  const [showServerInput, setShowServerInput] = useState(false);
  const [email, setEmail] = useState(syncConfig?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const signedIn = Boolean(syncConfig?.sessionToken);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setBusy(true);
    setFormError(null);
    const err = await onAuth(authMode, serverUrl, email, password);
    setBusy(false);
    if (err) {
      setFormError(err);
    } else {
      setPassword('');
    }
  };

  const displayError = formError ?? syncError;
  const userInitial = (syncConfig?.email?.trim().charAt(0) || 'F').toUpperCase();

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div
        className={`modal-card ${activeTab === 'account' ? 'modal-account-glow' : ''}`}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-topbar">
          <div className="modal-tab-rail">
            <button
              type="button"
              className={`modal-tab-btn ${activeTab === 'account' ? 'active' : ''}`}
              onClick={() => setActiveTab('account')}
            >
              <Cloud size={12} />
              Account
              {signedIn && <span className={`modal-tab-dot ${syncStatus}`} />}
            </button>
            <button
              type="button"
              className={`modal-tab-btn ${activeTab === 'general' ? 'active' : ''}`}
              onClick={() => setActiveTab('general')}
            >
              <Sliders size={12} />
              Preferences
            </button>
          </div>
          <button
            type="button"
            className="icon-btn modal-close-btn"
            onClick={onClose}
            title="Close (Esc)"
          >
            <X size={14} />
          </button>
        </div>

        {activeTab === 'account' ? (
          signedIn && syncConfig ? (
            <div className="account-panel">
              <div className="account-profile-card">
                <div className="account-avatar">{userInitial}</div>
                <div className="account-meta">
                  <div className="account-email">{syncConfig.email ?? 'Signed in'}</div>
                  <div className="account-subline">
                    <Globe size={10} />
                    <span>{formatHost(syncConfig.serverUrl)}</span>
                  </div>
                </div>
                <span className={`sync-pill ${syncStatus}`}>
                  {syncStatus === 'syncing' ? (
                    <>
                      <Loader2 size={10} className="spin" />
                      Syncing
                    </>
                  ) : syncStatus === 'synced' ? (
                    <>
                      <Check size={10} strokeWidth={2.6} />
                      Synced
                    </>
                  ) : syncStatus === 'offline' ? (
                    'Offline'
                  ) : (
                    'Action needed'
                  )}
                </span>
              </div>

              <div className="account-stat-strip">
                <div className="account-stat-cell">
                  <span className="account-stat-label">Last sync</span>
                  <span className="account-stat-val">
                    {formatSyncedTime(syncConfig.lastSyncedAt)}
                  </span>
                </div>
                <div className="account-stat-divider" />
                <div className="account-stat-cell">
                  <span className="account-stat-label">Revision</span>
                  <span className="account-stat-val tabular">r{String(syncConfig.revision)}</span>
                </div>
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
                <button
                  type="button"
                  className="btn account-signout-btn"
                  onClick={() => void onSignOut()}
                >
                  <LogOut size={12} />
                  Sign out
                </button>
              </div>
            </div>
          ) : (
            <div className="auth-panel">
              <div className="auth-hero">
                <div className="auth-emblem">
                  <Cloud size={17} strokeWidth={2.1} />
                </div>
                <div className="auth-hero-title">
                  {authMode === 'login' ? 'Sign in to Focused' : 'Create your account'}
                </div>
                <div className="auth-hero-sub">
                  Sync tasks, focus sessions &amp; guards across your devices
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
                    placeholder={
                      authMode === 'register' ? 'Password (min 12 characters)' : 'Password'
                    }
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

                {showServerInput ? (
                  <label className="auth-field auth-field-compact">
                    <span className="auth-field-icon">
                      <Globe size={12} />
                    </span>
                    <input
                      className="auth-input"
                      type="url"
                      placeholder="https://focused-api.christianw.dev"
                      value={serverUrl}
                      onChange={e => setServerUrl(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      className="auth-server-done"
                      onClick={() => setShowServerInput(false)}
                    >
                      Done
                    </button>
                  </label>
                ) : (
                  <div className="auth-server-bar">
                    <span className="auth-server-label">
                      <Globe size={11} />
                      <span>{formatHost(serverUrl)}</span>
                    </span>
                    <button
                      type="button"
                      className="auth-server-toggle"
                      onClick={() => setShowServerInput(true)}
                    >
                      Change server
                    </button>
                  </div>
                )}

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
                      <span>
                        {authMode === 'login' ? 'Sign in & sync' : 'Create account & sync'}
                      </span>
                      <ArrowRight size={13} />
                    </>
                  )}
                </button>
              </form>
            </div>
          )
        ) : (
          <div className="prefs-panel">
            <div className="prefs-section">
              <div className="prefs-section-label">Window</div>
              <div className="surface-group">
                <div className="prefs-row">
                  <div>
                    <div className="prefs-row-title">Pin Always on Top</div>
                    <div className="prefs-row-sub">Keep Focused floating above other windows</div>
                  </div>
                  <button
                    type="button"
                    className={`toggle ${settings.alwaysOnTop ? 'on' : ''}`}
                    onClick={() => void onUpdate({ alwaysOnTop: !settings.alwaysOnTop })}
                  />
                </div>

                <div className="prefs-row">
                  <div>
                    <div className="prefs-row-title">Launch on Startup</div>
                    <div className="prefs-row-sub">Auto-open when signing into Windows</div>
                  </div>
                  <button
                    type="button"
                    className={`toggle ${settings.launchOnStartup ? 'on' : ''}`}
                    onClick={() => void onUpdate({ launchOnStartup: !settings.launchOnStartup })}
                  />
                </div>

                <div className="prefs-row prefs-row-stack">
                  <div className="row-between" style={{ width: '100%' }}>
                    <span className="prefs-row-title">Window Opacity</span>
                    <span className="tabular prefs-opacity-badge">
                      {Math.round(settings.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    className="prefs-range"
                    type="range"
                    min={75}
                    max={100}
                    value={Math.round(settings.opacity * 100)}
                    onChange={e => void onUpdate({ opacity: Number(e.target.value) / 100 })}
                  />
                </div>
              </div>
            </div>

            <div className="prefs-section">
              <div className="row-between">
                <span className="prefs-section-label">Daily Work Goal</span>
                <span className="tabular prefs-goal-val">
                  {Math.round((settings.dailyGoalMinutes / 60) * 10) / 10}h / day
                </span>
              </div>
              <div className="prefs-goal-grid">
                {[120, 180, 240, 360, 480].map(mins => (
                  <button
                    key={mins}
                    type="button"
                    className={`prefs-goal-pill ${settings.dailyGoalMinutes === mins ? 'active' : ''}`}
                    onClick={() => void onUpdate({ dailyGoalMinutes: mins })}
                  >
                    {mins / 60}h
                  </button>
                ))}
              </div>
            </div>

            <div className="prefs-shortcuts">
              <div className="prefs-shortcut-item">
                <span className="kbd-group">
                  <kbd>Ctrl</kbd>
                  <kbd>Shift</kbd>
                  <kbd>K</kbd>
                </span>
                <span>Toggle Focused</span>
              </div>
              <div className="prefs-shortcut-item">
                <span className="kbd-group">
                  <kbd>Ctrl</kbd>
                  <kbd>N</kbd>
                </span>
                <span>New task</span>
              </div>
            </div>

            <div className="prefs-footer">
              <button type="button" className="btn btn-sm" onClick={() => void onOpenDataFolder()}>
                <FolderOpen size={12} />
                Data Folder
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger-soft"
                onClick={() => void onQuit()}
                disabled={strictLockActive}
                title={
                  strictLockActive ? 'Locked during Strict Lockdown' : 'Quit Focused completely'
                }
              >
                <Power size={12} />
                Quit Focused
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
