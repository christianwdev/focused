import type React from 'react';
import type { AppState } from '../../../shared/types';
import { getFocusedApi } from '../../bridge/focusedApi';
import { ChecklistView } from '../ChecklistView';
import { FocusView } from '../FocusView';
import { GuardView } from '../GuardView';
import type { NavTab } from './NavBar';

interface TabContentProps {
  tab: NavTab;
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState | null>>;
  setToast: React.Dispatch<React.SetStateAction<{ kind: 'error' | 'info'; text: string } | null>>;
}

export const TabContent: React.FC<TabContentProps> = ({ tab, state, setState, setToast }) => {
  const api = getFocusedApi();

  if (tab === 'tasks') {
    return (
      <ChecklistView
        state={state}
        onAddTask={async (title, tag) => setState(await api.addTask({ title, tag }))}
        onUpdateTask={async (id, patch) => setState(await api.updateTask(id, patch))}
        onDeleteTask={async id => setState(await api.deleteTask(id))}
        onReorderTask={async (id, dir) => setState(await api.reorderTask(id, dir))}
        onReorderList={async orderedIds => setState(await api.reorderTasksList(orderedIds))}
        onFocusTask={async taskId => setState(await api.startTimer({ taskId }))}
        onPauseTimer={async () => setState(await api.pauseTimer())}
      />
    );
  }

  if (tab === 'focus') {
    return (
      <FocusView
        state={state}
        onStart={async () => setState(await api.startTimer())}
        onPause={async () => setState(await api.pauseTimer())}
        onStopAndLog={async () => setState(await api.stopAndLogTimer())}
        onReset={async () => setState(await api.resetTimer())}
        onConfig={async patch => setState(await api.setTimerConfig(patch))}
      />
    );
  }

  return (
    <GuardView
      state={state}
      onError={text => setToast({ kind: 'error', text })}
      onGetRunningApps={() => api.getRunningApps()}
      onAddApp={async payload => {
        const res = await api.addGuardedApp(payload);
        setState(res.state);
        if (!res.ok && res.error) {
          setToast({ kind: 'error', text: res.error });
          return false;
        }
        return true;
      }}
      onUpdateApp={async (id, patch) => {
        const res = await api.updateGuardedApp(id, patch);
        setState(res.state);
        if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
      }}
      onDeleteApp={async id => {
        const res = await api.deleteGuardedApp(id);
        setState(res.state);
        if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
      }}
      onAddSite={async payload => {
        const res = await api.addGuardedSite(payload);
        setState(res.state);
        if (!res.ok && res.error) {
          setToast({ kind: 'error', text: res.error });
          return false;
        }
        return true;
      }}
      onUpdateSite={async (id, patch) => {
        const res = await api.updateGuardedSite(id, patch);
        setState(res.state);
        if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
      }}
      onDeleteSite={async id => {
        const res = await api.deleteGuardedSite(id);
        setState(res.state);
        if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
      }}
      onSyncHosts={async mode => {
        const res = await api.syncHostsBlock(mode);
        setState(res.state);
        if (!res.ok && res.error) {
          setToast({ kind: 'error', text: res.error });
        } else if (res.message) {
          setToast({ kind: 'info', text: res.message });
        }
      }}
      onStartLockdown={async (durationMinutes, strictMode) => {
        setState(await api.startLockdown({ durationMinutes, strictMode }));
      }}
      onStopLockdown={async emergencyOverride => {
        const res = await api.stopLockdown({ emergencyOverride });
        setState(res.state);
        if (!res.ok && res.error) setToast({ kind: 'error', text: res.error });
      }}
    />
  );
};
