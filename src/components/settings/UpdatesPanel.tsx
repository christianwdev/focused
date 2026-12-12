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
  const { actions } = useFocused();
  const [busy, setBusy] = useState(false);
  const [release, setRelease] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [enabled, setEnabled] = useState(reportingEnabled);

  async function handleUpdate() {
    setBusy(true);

    try {
      if (release) {
        const opened = await actions.downloadUpdate();

        setMessage(
          opened
            ? 'Quit Focused when ready, then run the downloaded installer.'
            : 'Could not open the download.',
        );
      } else {
        const next = await checkRelease();
        setRelease(next);
        setMessage(next ? 'New release available.' : 'You’re up to date.');
      }
    } catch {
      setMessage('Could not check for an update. Try again later.');
    } finally {
      setBusy(false);
    }
  }

  const label = release ? 'Download ' + release : 'Check now';

  return (
    <div className="prefs-section">
      <div className="prefs-section-label">Updates</div>
      <div className="surface-group">
        <div className="prefs-row">
          <div>
            <div className="prefs-row-title">Focused {currentVersion}</div>
            <div className="prefs-row-sub" role="status">
              {message || 'Check GitHub for a newer release.'}
            </div>
          </div>
          <button className="btn btn-sm" type="button" disabled={busy} onClick={handleUpdate}>
            {busy ? 'Checking…' : label}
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
