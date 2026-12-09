import type React from 'react';
import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Loader2, Shield, ShieldCheck } from 'lucide-react';
import type { AppState } from '../../../shared/types';
import { formatTimeOfDay } from '../../utils/format';

interface HostsFooterStripProps {
  hasSites: boolean;
  enabledSitesCount: number;
  hostsSynced: boolean;
  recentBlocks: AppState['recentBlocks'];
  onSyncHosts: (mode: 'apply' | 'clear') => Promise<void>;
}

function getHostsActionLabel(syncing: boolean, synced: boolean): string {
  if (syncing) return 'Syncing';
  return synced ? 'Re-sync' : 'OS Hosts';
}

function HostsActionIcon({ syncing, synced }: { syncing: boolean; synced: boolean }) {
  if (syncing) return <Loader2 size={10} className="spin" />;
  if (synced) return <Check size={10} strokeWidth={2.5} />;
  return <Shield size={10} />;
}

export const HostsFooterStrip: React.FC<HostsFooterStripProps> = ({
  hasSites,
  enabledSitesCount,
  hostsSynced,
  recentBlocks,
  onSyncHosts,
}) => {
  const [syncingHosts, setSyncingHosts] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);

  const handleSync = async (mode: 'apply' | 'clear') => {
    setSyncingHosts(true);
    try {
      await onSyncHosts(mode);
    } finally {
      setSyncingHosts(false);
    }
  };

  return (
    <>
      {hasSites && (
        <div className="guard-strip">
          <div className="guard-strip-left">
            <ShieldCheck size={13} color="#2dd4a0" />
            <div className="guard-strip-text">
              <span className="guard-strip-title">
                {hostsSynced ? 'Tab Guard + OS Hosts Active' : 'Tab Guard Active'}
              </span>
              <span className="guard-strip-sub">
                {hostsSynced
                  ? 'Blocked sites synced to Windows hosts'
                  : 'Zero-admin browser guard · optional OS hosts sync'}
              </span>
            </div>
          </div>

          <div className="guard-strip-actions">
            <button
              type="button"
              className={`guard-mini-btn ${hostsSynced ? 'synced' : ''}`}
              disabled={syncingHosts || enabledSitesCount === 0}
              title="Write enabled sites to Windows hosts file for full OS-level network blocking (prompts UAC)"
              onClick={() => void handleSync('apply')}
            >
              <HostsActionIcon syncing={syncingHosts} synced={hostsSynced} />
              {getHostsActionLabel(syncingHosts, hostsSynced)}
            </button>
            {hostsSynced && (
              <button
                type="button"
                className="guard-mini-btn danger"
                disabled={syncingHosts}
                title="Remove Focused entries from Windows hosts file"
                onClick={() => void handleSync('clear')}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {recentBlocks.length > 0 && (
        <div className="guard-recent-wrap">
          <button
            type="button"
            className="guard-recent-toggle"
            onClick={() => setRecentOpen(v => !v)}
          >
            <span className="guard-recent-left">
              {recentOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <span>Recent blocks</span>
            </span>
            <span className="tabular guard-recent-count">{recentBlocks.length}</span>
          </button>

          {recentOpen && (
            <div className="surface-group">
              {recentBlocks.slice(0, 6).map(block => (
                <div key={block.id} className="list-line">
                  <div className="guard-item-info">
                    <div style={{ fontSize: 12, fontWeight: 550, color: '#fb7185' }}>
                      {block.appName}
                    </div>
                    <div className="guard-item-sub">{block.reason}</div>
                  </div>
                  <span className="guard-item-sub tabular">{formatTimeOfDay(block.timestamp)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
};
