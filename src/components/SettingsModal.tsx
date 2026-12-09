import React, { useState } from 'react';
import { Cloud, CloudOff, FolderOpen, LogOut, Power, RefreshCw, X } from 'lucide-react';
import type { AppSettings, SyncConfig } from '../../shared/types';
import type { SyncStatus } from '../utils/syncClient';

interface SettingsModalProps {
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

export const SettingsModal: React.FC<SettingsModalProps> = ({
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
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [serverUrl, setServerUrl] = useState(
    syncConfig?.serverUrl ?? 'https://focused-api.christianw.dev',
  );
  const [email, setEmail] = useState(syncConfig?.email ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const signedIn = Boolean(syncConfig?.sessionToken);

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

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="row-between">
          <strong style={{ fontSize: 13.5, fontWeight: 600 }}>Settings</strong>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="sync-card">
          <div className="row-between">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {signedIn ? (
                <Cloud size={13} color={syncStatus === 'offline' ? '#f5a524' : '#2dd4a0'} />
              ) : (
                <CloudOff size={13} color="#8e95a3" />
              )}
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>Cloud Sync</span>
            </div>
            {signedIn && (
              <span className={`sync-pill ${syncStatus}`}>
                {syncStatus === 'syncing'
                  ? 'Syncing...'
                  : syncStatus === 'synced'
                    ? `Synced · r${String(syncConfig?.revision ?? 0)}`
                    : syncStatus === 'offline'
                      ? 'Offline'
                      : 'Needs login'}
              </span>
            )}
          </div>

          {signedIn && syncConfig ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 12, color: '#f3f4f6', fontWeight: 500 }}>
                  {syncConfig.email ?? 'Signed in'}
                </span>
                <span className="muted" style={{ fontSize: 10.5, wordBreak: 'break-all' }}>
                  {syncConfig.serverUrl}
                </span>
              </div>
              {syncError && <div style={{ fontSize: 11, color: '#fb7185' }}>{syncError}</div>}
              <div className="row-between">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={syncStatus === 'syncing'}
                  onClick={() => void onSyncNow()}
                >
                  <RefreshCw size={11} />
                  Sync now
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => void onSignOut()}
                >
                  <LogOut size={11} />
                  Sign out
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={e => void handleAuthSubmit(e)}
              style={{ display: 'flex', flexDirection: 'column', gap: 7 }}
            >
              <div className="segmented-pill" style={{ width: '100%' }}>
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

              <input
                className="input"
                type="url"
                placeholder="Sync server URL (https://focused-api.christianw.dev)"
                value={serverUrl}
                onChange={e => setServerUrl(e.target.value)}
                required
              />
              <input
                className="input"
                type="email"
                placeholder="Email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
              />
              <input
                className="input"
                type="password"
                placeholder={authMode === 'register' ? 'Password (min 12 chars)' : 'Password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
              {(formError ?? syncError) && (
                <div style={{ fontSize: 11, color: '#fb7185' }}>{formError ?? syncError}</div>
              )}
              <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>
                {busy
                  ? 'Connecting...'
                  : authMode === 'login'
                    ? 'Sign in & sync'
                    : 'Create account & sync'}
              </button>
            </form>
          )}
        </div>

        <div className="row-between">
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>Pin Always on Top</div>
            <div className="muted" style={{ fontSize: 11 }}>
              Float above other windows
            </div>
          </div>
          <button
            type="button"
            className={`toggle ${settings.alwaysOnTop ? 'on' : ''}`}
            onClick={() => void onUpdate({ alwaysOnTop: !settings.alwaysOnTop })}
          />
        </div>

        <div className="row-between">
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>Launch on Windows Startup</div>
            <div className="muted" style={{ fontSize: 11 }}>
              Auto-open Focused when signing in
            </div>
          </div>
          <button
            type="button"
            className={`toggle ${settings.launchOnStartup ? 'on' : ''}`}
            onClick={() => void onUpdate({ launchOnStartup: !settings.launchOnStartup })}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div className="row-between">
            <span style={{ fontSize: 12.5, fontWeight: 500 }}>Window Opacity</span>
            <span className="tabular muted">{Math.round(settings.opacity * 100)}%</span>
          </div>
          <input
            type="range"
            min={75}
            max={100}
            value={Math.round(settings.opacity * 100)}
            onChange={e => void onUpdate({ opacity: Number(e.target.value) / 100 })}
            style={{ width: '100%', accentColor: '#f4f5f7' }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="row-between">
            <span style={{ fontSize: 12.5, fontWeight: 500 }}>Daily Work Goal</span>
            <span className="tabular muted">
              {Math.round((settings.dailyGoalMinutes / 60) * 10) / 10}h
            </span>
          </div>
          <div style={{ display: 'flex', gap: 5 }}>
            {[120, 180, 240, 360, 480].map(mins => (
              <button
                key={mins}
                type="button"
                className={`chip ${settings.dailyGoalMinutes === mins ? 'active' : ''}`}
                onClick={() => void onUpdate({ dailyGoalMinutes: mins })}
              >
                {mins / 60}h
              </button>
            ))}
          </div>
        </div>

        <div
          className="muted"
          style={{
            fontSize: 11,
            borderTop: '1px solid rgba(255,255,255,0.06)',
            paddingTop: 9,
          }}
        >
          <strong style={{ color: '#f3f4f6' }}>Ctrl + Shift + K</strong> toggles Focused anywhere ·{' '}
          <strong style={{ color: '#f3f4f6' }}>Ctrl + N</strong> adds a task
        </div>

        <div className="row-between" style={{ marginTop: 2 }}>
          <button type="button" className="btn btn-sm" onClick={() => void onOpenDataFolder()}>
            <FolderOpen size={12} />
            Data Folder
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger-soft"
            onClick={() => void onQuit()}
            disabled={strictLockActive}
            title={strictLockActive ? 'Locked during Strict Lockdown' : 'Quit Focused completely'}
          >
            <Power size={12} />
            Quit
          </button>
        </div>
      </div>
    </div>
  );
};
