import { ChevronDown, Folders, FileText } from 'lucide-react';
import { useFocused } from '../context/FocusedContext';

type LibraryPage = 'projects' | 'notes';

export type WorkspacePage = 'board' | LibraryPage;

export type OpenLibrary = (page: LibraryPage) => void;

export function LibraryTabs({ page, onOpen }: { page: WorkspacePage; onOpen: OpenLibrary }) {
  return (
    <>
      <button type="button" aria-pressed={page === 'projects'} onClick={() => onOpen('projects')}>
        <Folders size={16} />
        Projects
      </button>
      <button type="button" aria-pressed={page === 'notes'} onClick={() => onOpen('notes')}>
        <FileText size={16} />
        Notes
      </button>
    </>
  );
}

export function ChecklistWorkspace({ onOpen }: { onOpen: OpenLibrary }) {
  const { state, actions } = useFocused();
  const project = state.projects.find(p => p.id === state.selectedProjectId);

  return (
    <nav className="checklist-workspace" aria-label="Project navigation">
      <label className="checklist-project" title={project?.name}>
        <span>{project?.name}</span>
        <ChevronDown size={14} />
        <select
          className="project-select"
          aria-label="Current project"
          value={state.selectedProjectId}
          onChange={e => actions.editProject({ op: 'select', id: e.target.value })}
        >
          {state.projects.map(p => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <LibraryTabs page="board" onOpen={onOpen} />
    </nav>
  );
}
