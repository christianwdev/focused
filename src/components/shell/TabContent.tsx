import { useFocused } from '../../context/FocusedContext';
import type { OpenLibrary } from '../LibraryTabs';
import { ChecklistView } from '../ChecklistView';
import { FocusView } from '../FocusView';
import { GuardView } from '../GuardView';
import type { NavTab } from './NavBar';

export function TabContent({ tab, onOpenLibrary }: { tab: NavTab; onOpenLibrary: OpenLibrary }) {
  const { state } = useFocused();

  if (tab === 'tasks')
    return <ChecklistView key={state.selectedProjectId} onOpenLibrary={onOpenLibrary} />;

  if (tab === 'focus') return <FocusView />;

  return <GuardView />;
}
