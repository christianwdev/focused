import { FolderInput } from 'lucide-react';
import type { TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';

export function MoveTask({ task, onMoved }: { task: TaskItem; onMoved?: () => void }) {
  const { state, actions } = useFocused();

  if (state.projects.length < 2) return null;

  return (
    <label className="icon-btn board-move" title="Move to project">
      <FolderInput size={15} />
      <select
        aria-label="Move to project"
        value={task.projectId ?? ''}
        onChange={async e => {
          const project = e.target.value;
          await actions.editProject({ op: 'move', task: task.id, project });
          onMoved?.();
        }}
      >
        {state.projects.map(p => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}
