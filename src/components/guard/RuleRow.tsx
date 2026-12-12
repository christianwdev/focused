import { useState, type ReactNode } from 'react';
import { AppWindow, ChevronDown, Globe, ShieldCheck, Trash2 } from 'lucide-react';

interface RuleRowProps {
  kind: 'app' | 'website';
  name: string;
  target: string;
  enabled: boolean;
  strictActive: boolean;
  policy: string;
  blocked?: boolean;
  running?: boolean;
  safeNote?: string | undefined;
  onToggle: () => Promise<void>;
  onDelete: () => Promise<void>;
  children: ReactNode;
}

export function RuleRow({
  kind,
  name,
  target,
  enabled,
  strictActive,
  policy,
  blocked,
  running,
  safeNote,
  onToggle,
  onDelete,
  children,
}: RuleRowProps) {
  const [open, setOpen] = useState(false);
  const Icon = kind === 'app' ? AppWindow : Globe;
  const locked = strictActive && enabled;
  const verb = enabled ? 'Disable ' : 'Enable ';
  const status = enabled ? 'Included in lockdown' : 'Rule paused';

  return (
    <div className="guard-list-row" data-kind={kind} data-enabled={enabled}>
      <div className="row-between">
        <button
          type="button"
          className="guard-row-lead"
          aria-expanded={open}
          onClick={() => setOpen(v => !v)}
        >
          <span className="guard-kind-icon">
            <Icon size={16} />
          </span>
          <span className="guard-item-info">
            <span className="guard-item-title-row">
              <span className="guard-item-name" title={name}>
                {name}
              </span>
              {running && <span className="badge-open">Open</span>}
              {safeNote && <ShieldCheck size={13} color="var(--mint)" aria-label="Vanguard Safe" />}
            </span>
            <span className="guard-item-sub" title={target}>
              {target}
            </span>
          </span>
          <span className={enabled && blocked ? 'rule-policy blocked' : 'rule-policy'}>
            {policy}
          </span>
          <ChevronDown className="rule-caret" size={13} />
        </button>
        <button
          type="button"
          className={enabled ? 'toggle on' : 'toggle'}
          aria-pressed={enabled}
          disabled={locked}
          aria-label={verb + name}
          title={locked ? 'Locked during Strict Lockdown' : verb + name}
          onClick={onToggle}
        />
      </div>
      <div
        className="guard-reveal"
        data-open={open}
        ref={el => {
          if (el) el.inert = !open;
        }}
      >
        <div>
          <div className="rule-details">
            {enabled && children}
            {safeNote && <p className="muted">{safeNote}</p>}
            <div className="row-between">
              <span className="muted">{locked ? 'Locked during Strict Lockdown' : status}</span>
              {!strictActive && (
                <button type="button" className="remove-rule" onClick={onDelete}>
                  <Trash2 size={12} /> Remove {kind}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
