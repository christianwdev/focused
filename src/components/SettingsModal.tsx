import { useEffect, useState } from 'react';
import { Cloud, Sliders, X } from 'lucide-react';
import type { AppSettings, SyncConfig } from '../../shared/types';
import type { SyncStatus } from '../utils/syncClient';
import { AccountPanel } from './settings/AccountPanel';
import { PreferencesPanel } from './settings/PreferencesPanel';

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

export function SettingsModal({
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
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<'account' | 'general'>(initialTab);
  const signedIn = Boolean(syncConfig?.sessionToken);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay-backdrop" role="presentation" onClick={onClose}>
      <dialog
        open
        aria-label="Focused Settings"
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
          <AccountPanel
            syncConfig={syncConfig}
            syncStatus={syncStatus}
            syncError={syncError}
            onAuth={onAuth}
            onSyncNow={onSyncNow}
            onSignOut={onSignOut}
          />
        ) : (
          <PreferencesPanel
            settings={settings}
            strictLockActive={strictLockActive}
            onUpdate={onUpdate}
            onOpenDataFolder={onOpenDataFolder}
            onQuit={onQuit}
          />
        )}
      </dialog>
    </div>
  );
}
