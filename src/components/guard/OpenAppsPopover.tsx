import { Plus, RefreshCw, X } from 'lucide-react';
import type { RunningProcessInfo } from '../../../shared/types';

interface OpenAppsPopoverProps {
  apps: RunningProcessInfo[];
  scanning: boolean;
  onRefresh: () => Promise<void>;
  onPickApp: (proc: RunningProcessInfo) => Promise<void>;
  onClose: () => void;
}

export function OpenAppsPopover({
  apps,
  scanning,
  onRefresh,
  onPickApp,
  onClose,
}: OpenAppsPopoverProps) {
  return (
    <div className="guard-picker-popover">
      <div className="guard-picker-head">
        <span>Running Windows Apps</span>
        <div className="guard-picker-actions">
          <button
            type="button"
            className="guard-picker-close"
            onClick={onRefresh}
            disabled={scanning}
            title="Refresh open apps"
          >
            <RefreshCw size={11} className={scanning ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="guard-picker-close"
            aria-label="Close running apps popover"
            onClick={onClose}
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {apps.length > 0 ? (
        <div className="guard-running-list">
          {apps.map(proc => (
            <button
              key={proc.processName}
              type="button"
              className="guard-picker-item"
              onClick={() => onPickApp(proc)}
            >
              <div className="guard-item-info">
                <span className="guard-running-name">{proc.displayName}</span>
                <span className="guard-item-sub tabular">{proc.processName}</span>
              </div>
              <span className="guard-picker-add">
                <Plus size={11} />
                Block
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="guard-drawer-empty">
          {scanning ? 'Scanning open Windows apps...' : 'All open apps are already added.'}
        </div>
      )}
    </div>
  );
}
