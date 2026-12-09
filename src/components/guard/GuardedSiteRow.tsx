import type React from 'react';
import { Clock, Globe, Lock, Trash2 } from 'lucide-react';
import type { AppState, GuardedSitePatch } from '../../../shared/types';

type GuardedSiteItem = AppState['guardedSites'][number];

interface GuardedSiteRowProps {
  site: GuardedSiteItem;
  strictActive: boolean;
  onUpdate: (patch: GuardedSitePatch) => Promise<void>;
  onDelete: () => Promise<void>;
}

function getRuleToggleTitle(enabled: boolean, strictActive: boolean): string {
  if (strictActive && enabled) return 'Locked during Strict Lockdown';
  return enabled ? 'Disable rule' : 'Enable rule';
}

export const GuardedSiteRow: React.FC<GuardedSiteRowProps> = ({
  site,
  strictActive,
  onUpdate,
  onDelete,
}) => (
  <div className={`guard-list-row ${site.enabled ? 'is-enabled' : 'is-disabled'}`}>
    <div className="row-between">
      <div className="guard-row-lead">
        <div className={`guard-kind-icon ${site.enabled ? 'active' : ''}`}>
          <Globe size={12} />
        </div>
        <div className="guard-item-info">
          <div className="guard-item-title-row">
            <span className="guard-item-name">{site.name}</span>
            {site.enabled && site.alwaysBlock && <span className="badge-locked">24/7</span>}
          </div>
          <div className="guard-item-sub tabular">{site.domains[0]}</div>
        </div>
      </div>

      <div className="guard-row-controls">
        {!strictActive && (
          <button
            type="button"
            className="icon-btn danger guard-del-btn"
            onClick={() => void onDelete()}
            title="Remove website"
          >
            <Trash2 size={12} />
          </button>
        )}
        <button
          type="button"
          className={`toggle ${site.enabled ? 'on' : ''}`}
          disabled={strictActive && site.enabled}
          title={getRuleToggleTitle(site.enabled, strictActive)}
          onClick={() => void onUpdate({ enabled: !site.enabled })}
        />
      </div>
    </div>

    {site.enabled && (
      <div className="guard-mode-rail">
        <button
          type="button"
          className={`guard-mode-btn ${!site.alwaysBlock ? 'active mint' : ''}`}
          disabled={strictActive}
          onClick={() => void onUpdate({ alwaysBlock: false, blockDuringFocus: true })}
        >
          <Clock size={10} />
          Focus &amp; Lockdown
        </button>
        <button
          type="button"
          className={`guard-mode-btn ${site.alwaysBlock ? 'active danger' : ''}`}
          disabled={strictActive}
          onClick={() => void onUpdate({ alwaysBlock: true })}
        >
          <Lock size={10} />
          Always Block
        </button>
      </div>
    )}
  </div>
);
