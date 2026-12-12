import { Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useAgentApi } from '../../hooks/useAgentApi';

export function AgentApiPanel() {
  const { endpoint, token, error, busy, message, control, copyKey } = useAgentApi();

  return (
    <div className="prefs-section">
      <div className="prefs-section-label">Integrations</div>
      <div className="surface-group">
        <div className="prefs-row">
          <div>
            <div className="prefs-row-title">Local task API</div>
            <div className="prefs-row-sub" id="agent-api-scope">
              Agents and apps on this PC with the key can read all tasks and notes until you quit
              Focused.
            </div>
          </div>
          <button
            type="button"
            aria-label="Local task API"
            aria-describedby="agent-api-scope"
            aria-pressed={Boolean(endpoint)}
            className={`toggle ${endpoint ? 'on' : ''}`}
            disabled={busy}
            onClick={() => control(endpoint ? 'disable' : 'enable')}
          />
        </div>
        {endpoint && (
          <div className="prefs-row prefs-row-stack">
            <input
              className="text-input agent-api-field"
              aria-label="Task endpoint"
              readOnly
              value={endpoint}
              onFocus={event => event.currentTarget.select()}
            />
            <div className="prefs-row-sub">
              Send the key as a Bearer token in the Authorization header.
            </div>
            {token && (
              <input
                className="text-input agent-api-field"
                aria-label="API key"
                readOnly
                spellCheck={false}
                value={token}
                onFocus={event => event.currentTarget.select()}
              />
            )}
            <div className="agent-api-actions">
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => control(token ? 'status' : 'reveal')}
              >
                {token ? <EyeOff size={12} /> : <Eye size={12} />}
                {token ? 'Hide key' : 'Show key'}
              </button>
              {token && (
                <button type="button" className="btn btn-sm" onClick={copyKey} disabled={busy}>
                  <Copy size={12} /> Copy
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                title="Revoke the current key and generate a new one"
                onClick={() => control('rotate')}
              >
                <RefreshCw size={12} /> Replace key
              </button>
            </div>
          </div>
        )}
      </div>
      {error && (
        <div className="auth-error-banner" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="prefs-row-sub" role="status">
          {message}
        </div>
      )}
    </div>
  );
}
