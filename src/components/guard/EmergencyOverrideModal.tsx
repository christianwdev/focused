import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

const OVERRIDE_PHRASE = 'i choose to break focus';
const COOLDOWN_SECONDS = 20;

interface EmergencyOverrideModalProps {
  onClose: () => void;
  onConfirmOverride: () => Promise<void>;
}

export function EmergencyOverrideModal({
  onClose,
  onConfirmOverride,
}: EmergencyOverrideModalProps) {
  const [countdown, setCountdown] = useState(COOLDOWN_SECONDS);
  const [input, setInput] = useState('');

  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', escape, true);

    return () => window.removeEventListener('keydown', escape, true);
  }, [onClose]);

  useEffect(() => {
    const id = setInterval(() => {
      setCountdown(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(id);
  }, []);

  const phraseMatches = input.trim().toLowerCase() === OVERRIDE_PHRASE;

  const handleConfirm = async () => {
    await onConfirmOverride();
    onClose();
  };

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="row-between">
          <div className="override-header">
            <AlertTriangle size={16} />
            <strong className="override-title">Break Strict Lockdown?</strong>
          </div>
          <button type="button" className="icon-btn" aria-label="Close modal" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <p className="muted override-copy">
          Wait out the 20s cooldown and type{' '}
          <strong className="override-phrase">{OVERRIDE_PHRASE}</strong> to unlock early.
        </p>

        <input
          className="text-input"
          aria-label="Override confirmation phrase"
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
            onClick={handleConfirm}
          >
            {countdown > 0 ? `Wait ${String(countdown)}s` : 'Unlock Now'}
          </button>
        </div>
      </div>
    </div>
  );
}
