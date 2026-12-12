import { RuleRow } from './RuleRow';
import { Clock, Lock } from 'lucide-react';
import type { AppState, GuardedSitePatch } from '../../../shared/types';

type GuardedSiteItem = AppState['guardedSites'][number];

interface GuardedSiteRowProps {
  site: GuardedSiteItem;
  strictActive: boolean;
  onUpdate: (patch: GuardedSitePatch) => Promise<void>;
  onDelete: () => Promise<void>;
}

export function GuardedSiteRow({ site, strictActive, onUpdate, onDelete }: GuardedSiteRowProps) {
  const mode = site.blockDuringFocus ? 'Focus' : 'Lockdown';

  return (
    <RuleRow
      kind="website"
      name={site.name}
      target={site.domains[0] ?? site.name}
      enabled={site.enabled}
      strictActive={strictActive}
      policy={site.alwaysBlock ? 'Always' : mode}
      blocked={site.alwaysBlock}
      onToggle={() => onUpdate({ enabled: !site.enabled })}
      onDelete={onDelete}
    >
      <div className="guard-mode-rail">
        <button
          type="button"
          className={`guard-mode-btn ${!site.alwaysBlock ? 'active mint' : ''}`}
          disabled={strictActive}
          aria-pressed={!site.alwaysBlock}
          onClick={() => onUpdate({ alwaysBlock: false, blockDuringFocus: true })}
        >
          <Clock size={10} />
          Focus &amp; Lockdown
        </button>
        <button
          type="button"
          className={`guard-mode-btn ${site.alwaysBlock ? 'active danger' : ''}`}
          disabled={strictActive}
          aria-pressed={site.alwaysBlock}
          onClick={() => onUpdate({ alwaysBlock: true })}
        >
          <Lock size={10} />
          Always Block
        </button>
      </div>
    </RuleRow>
  );
}
