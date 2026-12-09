import type { AppState } from '../../../shared/types';
import type { FocusedActions } from '../../hooks/useFocusedActions';
import { ChecklistView } from '../ChecklistView';
import { FocusView } from '../FocusView';
import { GuardView } from '../GuardView';
import type { NavTab } from './NavBar';

interface TabContentProps {
  tab: NavTab;
  state: AppState;
  actions: FocusedActions;
  onError: (text: string) => void;
}

export function TabContent({ tab, state, actions, onError }: TabContentProps) {
  if (tab === 'tasks') {
    return (
      <ChecklistView
        state={state}
        onAddTask={actions.addTask}
        onUpdateTask={actions.updateTask}
        onDeleteTask={actions.deleteTask}
        onReorderTask={actions.reorderTask}
        onReorderList={actions.reorderTasksList}
        onFocusTask={actions.startTimer}
        onPauseTimer={actions.pauseTimer}
      />
    );
  }

  if (tab === 'focus') {
    return (
      <FocusView
        state={state}
        onStart={() => actions.startTimer()}
        onPause={actions.pauseTimer}
        onStopAndLog={actions.stopAndLogTimer}
        onReset={actions.resetTimer}
        onConfig={actions.setTimerConfig}
      />
    );
  }

  return (
    <GuardView
      state={state}
      onError={onError}
      onGetRunningApps={actions.getRunningApps}
      onAddApp={actions.addGuardedApp}
      onUpdateApp={actions.updateGuardedApp}
      onDeleteApp={actions.deleteGuardedApp}
      onAddSite={actions.addGuardedSite}
      onUpdateSite={actions.updateGuardedSite}
      onDeleteSite={actions.deleteGuardedSite}
      onSyncHosts={actions.syncHostsBlock}
      onStartLockdown={actions.startLockdown}
      onStopLockdown={actions.stopLockdown}
    />
  );
}
