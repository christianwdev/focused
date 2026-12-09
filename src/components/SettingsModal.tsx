import { useEffect, useState } from 'react';
import { Cloud, Sliders, X } from 'lucide-react';
import { useFocused } from '../context/FocusedContext';
import { AccountPanel } from './settings/AccountPanel';
import { PreferencesPanel } from './settings/PreferencesPanel';

interface SettingsModalProps {
  initialTab: 'account' | 'general';
  onClose: () => void;
}

export function SettingsModal({ initialTab, onClose }: SettingsModalProps) {
  const { state, actions, syncConfig, syncStatus, syncError, onAuth, onSyncNow, onSignOut } =
    useFocused();

  const [activeTab, setActiveTab] = useState<'account' | 'general'>(initialTab);
  const signedIn = Boolean(syncConfig?.sessionToken);
  const strictLockActive = state.lockdown.active && state.lockdown.strictMode;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleQuit = async () => {
    const ok = await actions.quitApp();

    if (!ok) onClose();
  };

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
            settings={state.settings}
            strictLockActive={strictLockActive}
            onUpdate={actions.updateSettings}
            onOpenDataFolder={actions.openDataFolder}
            onQuit={handleQuit}
          />
        )}
      </dialog>
    </div>
  );
}
