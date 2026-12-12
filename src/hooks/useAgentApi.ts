import { useEffect, useState } from 'react';
import type { AgentApiAction, AgentApiStatus } from '../../shared/types';
import { getFocusedApi } from '../bridge/focusedApi';

const ACCESS_ERROR = 'Could not check API access. Reopen Preferences to try again.';

export function useAgentApi() {
  const [status, setStatus] = useState<AgentApiStatus>({ endpoint: null });
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadStatus() {
      const result = await getFocusedApi().controlAgentApi('status');

      if (active) {
        setStatus(result);
        setBusy(false);
      }
    }

    loadStatus().catch(() => {
      if (active) setMessage(ACCESS_ERROR);
    });

    return () => {
      active = false;
    };
  }, []);

  const control = async (action: AgentApiAction) => {
    setBusy(true);
    setMessage('');

    try {
      const result = await getFocusedApi().controlAgentApi(action);

      setStatus(result);

      if (action === 'rotate' && result.endpoint) {
        setMessage('Key replaced. Existing clients need the new key.');
      }
    } catch {
      setMessage(ACCESS_ERROR);
    } finally {
      setBusy(false);
    }
  };

  const copyKey = async () => {
    if (!status.token) return;

    try {
      await navigator.clipboard.writeText(status.token);
      setMessage('Key copied.');
    } catch {
      setMessage('Select the key and press Ctrl+C to copy it.');
    }
  };

  return { ...status, busy, message, control, copyKey };
}
