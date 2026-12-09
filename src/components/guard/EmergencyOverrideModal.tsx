import type React from 'react';
import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

const OVERRIDE_PHRASE = 'i choose to break focus';

interface EmergencyOverrideModalProps {
  onClose: () => void;
  onConfirmOverride: () => Promise<void>;
}

export const EmergencyOverrideModal: React.FC<EmergencyOverrideModalProps> = ({
  onClose,
  onConfirmOverride,
}) => {
  const [countdown, setCountdown] = useState(20);
  const [input, setInput] = useState('');

  useEffect(() => {
    const id = setInterval(() => {
      setCountdown(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const phraseMatches = input.trim().toLowerCase() === OVERRIDE_PHRASE;

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="row-between">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fb7185' }}>
            <AlertTriangle size={16} />
            <strong style={{ fontSize: 13.5 }}>Break Strict Lockdown?</strong>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <p className="muted" style={{ lineHeight: 1.5 }}>
          Wait out the 20s cooldown and type{' '}
          <strong style={{ color: '#f3f4f6' }}>{OVERRIDE_PHRASE}</strong> to unlock early.
        </p>

        <input
          className="text-input"
          placeholder={OVERRIDE_PHRASE}
          value={input}
          onChange={e => setInput(e.target.value)}
        />

        <div className="row-between">
          <button type="button" className="btn" onClick={onClose}>
            Stay Focused
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={countdown > 0 || !phraseMatches}
            onClick={() => {
              void onConfirmOverride().then(() => {
                onClose();
                return undefined;
              });
            }}
          >
            {countdown > 0 ? `Wait ${String(countdown)}s` : 'Unlock Now'}
          </button>
        </div>
      </div>
    </div>
  );
};
