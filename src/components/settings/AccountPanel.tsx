import type { SyncConfig } from '../../../shared/types';
import type { SyncStatus } from '../../utils/syncClient';
import { AuthFormPanel } from './AuthFormPanel';
import { SignedInProfile } from './SignedInProfile';

const DEFAULT_SYNC_SERVER = 'https://focused-api.christianw.dev';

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

export function AccountPanel({
  syncConfig,
  syncStatus,
  syncError,
  onAuth,
  onSyncNow,
  onSignOut,
}: AccountPanelProps) {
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
}
