import { ChevronDown, Folder, Inbox, Folders, FileText } from 'lucide-react';
import { useFocused } from '../context/FocusedContext';

type LibraryPage = 'projects' | 'notes';

export type WorkspacePage = 'board' | LibraryPage;

export type OpenLibrary = (page: LibraryPage) => void;

export function LibraryTabs({
  page,
  onOpen,
  compact = false,
}: {
  page: WorkspacePage;
  onOpen: OpenLibrary;
  compact?: boolean;
}) {
  return (
    <>
      <button
        type="button"
        title="Projects"
        aria-label="Projects"
        aria-pressed={page === 'projects'}
        onClick={() => onOpen('projects')}
      >
        <Folders size={16} />
        {!compact && 'Projects'}
      </button>
      <button
        type="button"
        title="Notes"
        aria-label="Notes"
        aria-pressed={page === 'notes'}
        onClick={() => onOpen('notes')}
      >
        <FileText size={16} />
        {!compact && 'Notes'}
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
        {state.selectedProjectId ? <Folder size={17} /> : <Inbox size={17} />}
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
      <LibraryTabs compact page="board" onOpen={onOpen} />
    </nav>
  );
}
