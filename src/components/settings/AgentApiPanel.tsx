import { Copy, Eye, EyeOff, RefreshCw, Terminal } from 'lucide-react';
import { useAgentApi } from '../../hooks/useAgentApi';

function KeyControls({
  api,
  write = false,
}: {
  api: ReturnType<typeof useAgentApi>;
  write?: boolean;
}) {
  const { busy, control, copyKey } = api;
  const key = write ? api.writeToken : api.token;
  const reveal = write ? 'revealwrite' : 'reveal';

  return (
    <>
      {key && (
        <input
          className="text-input agent-api-field"
          aria-label={write ? 'Agent key' : 'API key'}
          readOnly
          spellCheck={false}
          value={key}
          onFocus={e => e.currentTarget.select()}
        />
      )}
      <div className="agent-api-actions">
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={() => control(key ? 'status' : reveal)}
        >
          {key ? <EyeOff size={12} /> : <Eye size={12} />}
          {key ? 'Hide key' : 'Show key'}
        </button>
        {key && (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => copyKey(key)}>
            <Copy size={12} />
            Copy
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          title={write ? 'Revoke and replace the agent key' : 'Revoke and replace the read key'}
          onClick={() => control(write ? 'rotatewrite' : 'rotate')}
        >
          <RefreshCw size={12} />
          Replace key
        </button>
      </div>
    </>
  );
}

export function AgentApiPanel() {
  const api = useAgentApi();
  const { endpoint, writeEnabled, error, busy, message, control, copySetup } = api;

  return (
    <div className="prefs-section">
      <div className="prefs-section-label">Integrations</div>
      <div className="surface-group">
        <div className="prefs-row">
          <div>
            <div className="prefs-row-title">Local task API</div>
            <div className="prefs-row-sub" id="agent-api-scope">
              Share all tasks and notes on this PC until you quit Focused. Access starts read-only.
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
          <>
            <div className="prefs-row prefs-row-stack">
              <div className="prefs-row-title">Read-only key</div>
              <input
                className="text-input agent-api-field"
                aria-label="Task endpoint"
                readOnly
                value={endpoint}
                onFocus={e => e.currentTarget.select()}
              />
              <KeyControls api={api} />
            </div>
            <div className="prefs-row prefs-row-stack agent-writes">
              <div className="row-between prefs-row-head">
                <div className="prefs-row-title">Allow agent edits</div>
                <button
                  type="button"
                  aria-label="Allow agent edits"
                  aria-describedby="agent-write-scope"
                  aria-pressed={Boolean(writeEnabled)}
                  className={`toggle ${writeEnabled ? 'on' : ''}`}
                  disabled={busy}
                  onClick={() => control(writeEnabled ? 'disablewrite' : 'enablewrite')}
                />
              </div>
              <div className="prefs-row-sub" id="agent-write-scope">
                A separate key can read and edit every task and project, including notes and
                completion. Turning this off revokes it immediately.
              </div>
              {writeEnabled && <KeyControls api={api} write />}
            </div>
            <div className="prefs-row prefs-row-stack">
              <div className="prefs-row-title">Connect an agent</div>
              <input
                className="text-input agent-api-field"
                readOnly
                aria-label="API discovery URL"
                value={new URL(endpoint).origin + '/v1'}
                onFocus={e => e.currentTarget.select()}
              />
              <div className="prefs-row-sub">
                Save a key as FOCUSED_API_TOKEN in your agent’s secret settings. Send it as a Bearer
                token. The setup instructions contain no keys.
              </div>
              <button type="button" className="btn btn-sm" onClick={copySetup}>
                <Terminal size={13} />
                Copy agent setup
              </button>
            </div>
          </>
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
