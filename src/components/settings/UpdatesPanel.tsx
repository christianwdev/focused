import { useState } from 'react';
import { useFocused } from '../../context/FocusedContext';
import {
  checkRelease,
  currentVersion,
  reportingAvailable,
  reportingEnabled,
  setReporting,
} from '../../utils/releases';

export function UpdatesPanel() {
  const { actions, state } = useFocused();
  const [busy, setBusy] = useState(false);
  const [release, setRelease] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [enabled, setEnabled] = useState(reportingEnabled);

  async function handleUpdate() {
    setBusy(true);

    try {
      if (release) {
        setMessage(
          'Downloading and verifying ' + release + '. Focused will restart automatically.',
        );

        const result = await actions.installUpdate(release);
        setMessage(result.error);
        setRelease(null);
      } else {
        const next = await checkRelease();
        setRelease(next);

        setMessage(
          next ? next + ' is ready. Focused will save your work and reopen.' : 'You’re up to date.',
        );
      }
    } catch {
      setMessage(
        release
          ? 'Could not start the update. Try again.'
          : 'Could not check for updates. Try again later.',
      );
    } finally {
      setBusy(false);
    }
  }

  const label = release ? 'Update & restart' : 'Check now';
  const progress = release ? 'Updating…' : 'Checking…';

  let blocked = '';

  if (state.lockdown.active) blocked = 'Wait for Lockdown to end before updating.';
  else if (state.timer.running) blocked = 'Pause your timer before updating.';

  return (
    <div className="prefs-section">
      <div className="prefs-section-label">Updates</div>
      <div className="surface-group">
        <div className="prefs-row update-row">
          <div>
            <div className="prefs-row-title">Focused {currentVersion}</div>
            <div className="prefs-row-sub" role="status">
              {(release && !busy && blocked) || message || 'Check for a newer version of Focused.'}
            </div>
          </div>
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy || Boolean(release && blocked)}
            onClick={handleUpdate}
          >
            {busy ? progress : label}
          </button>
        </div>
        {reportingAvailable && (
          <div className="prefs-row">
            <div>
              <div className="prefs-row-title">Share install count</div>
              <div className="prefs-row-sub">
                Send a random installation ID and version once per release. No task or account data.
              </div>
            </div>
            <button
              className={enabled ? 'toggle on' : 'toggle'}
              aria-pressed={enabled}
              aria-label="Share install count"
              type="button"
              onClick={() => {
                setEnabled(!enabled);

                setReporting(!enabled).catch(() =>
                  setMessage('Install count unavailable. Focused will retry at launch.'),
                );
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
