import { Folder, FolderInput, Inbox } from 'lucide-react';
import type { TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { ChoiceMenu } from './ChoiceMenu';

export function MoveTask({ task, onMoved }: { task: TaskItem; onMoved?: () => void }) {
  const { state, actions } = useFocused();

  if (state.projects.length < 2) return null;

  return (
    <ChoiceMenu
      className="icon-btn board-move"
      label="Move to project"
      value={task.projectId ?? ''}
      options={state.projects.map(p => ({
        id: p.id,
        label: p.name,
        icon: p.id ? <Folder size={15} /> : <Inbox size={15} />,
      }))}
      onChange={async project => {
        await actions.editProject({ op: 'move', task: task.id, project });
        onMoved?.();
      }}
    >
      <FolderInput size={15} />
    </ChoiceMenu>
  );
}
