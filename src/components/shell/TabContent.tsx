import { ChecklistView } from '../ChecklistView';
import { FocusView } from '../FocusView';
import { GuardView } from '../GuardView';
import type { NavTab } from './NavBar';

export function TabContent({ tab }: { tab: NavTab }) {
  if (tab === 'tasks') return <ChecklistView />;

  if (tab === 'focus') return <FocusView />;

  return <GuardView />;
}
