import { useFocused } from '../../context/FocusedContext';
import { ChecklistView } from '../ChecklistView';
import { FocusView } from '../FocusView';
import { GuardView } from '../GuardView';
import type { NavTab } from './NavBar';

export function TabContent({ tab }: { tab: NavTab }) {
  const { state } = useFocused();

  if (tab === 'tasks') return <ChecklistView key={state.selectedProjectId} />;

  if (tab === 'focus') return <FocusView />;

  return <GuardView />;
}
