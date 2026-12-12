import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useProjectMenu, useTaskMenu } from './WorkspaceActions';
import {
  Ellipsis,
  ArrowUpRight,
  FileText,
  Folder,
  FolderPlus,
  Inbox,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { Project } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { noteExcerpt, parseTaskNotes } from '../utils/taskNotes';

const colors = ['#80b9ff', '#b69afa', '#56d8b0', '#ffad80', '#f88eb5', '#e4c579'];

function accent(index: number): CSSProperties & { '--accent': string } {
  return { '--accent': colors[index % colors.length] ?? 'var(--mint)' };
}

function FolderCard({
  project,
  index,
  onOpen,
}: {
  project: Project;
  index: number;
  onOpen: () => void;
}) {
  const { state } = useFocused();
  const menu = useProjectMenu();
  const tasks = state.tasks.filter(task => task.projectId === project.id);
  const done = tasks.filter(task => task.completed).length;
  const notes = tasks.filter(task => parseTaskNotes(task.notes).body.trim()).length;
  const progress = tasks.length ? Math.round((100 * done) / tasks.length) : 0;
  const Icon = project.id ? Folder : Inbox;
  const current = project.id === state.selectedProjectId;

  return (
    <div className="folder-wrap">
      <button
        type="button"
        className="folder-card"
        onContextMenu={e => menu(e, project)}
        aria-pressed={current}
        onClick={onOpen}
        style={accent(index)}
      >
        <span className="library-row">
          <span className="folder-icon">
            <Icon size={21} />
          </span>
          {current && <span className="current-project">Current</span>}
          {!project.id && <ArrowUpRight className="folder-arrow" size={17} />}
        </span>
        <strong>{project.name}</strong>
        <span className="library-row folder-counts">
          {tasks.length - done} open <span>·</span> {done} done <span>·</span> {notes}{' '}
          {notes === 1 ? 'note' : 'notes'}
        </span>
        <span className="library-row folder-progress">
          <span>
            <span style={{ width: progress + '%' }} />
          </span>
          {progress}%
        </span>
      </button>
      {project.id && (
        <button
          type="button"
          className="folder-more icon-btn"
          aria-label={'Manage ' + project.name}
          title="Manage project"
          onClick={e => menu(e, project)}
          onContextMenu={e => menu(e, project)}
        >
          <Ellipsis size={16} />
        </button>
      )}
    </div>
  );
}

function NoteCards({ query, onEdit }: { query: string; onEdit: (id: string) => void }) {
  const { state } = useFocused();

  const menu = useTaskMenu();

  const notes = state.tasks.flatMap(task => {
    const { body } = parseTaskNotes(task.notes);

    if (!body.trim()) return [];
    const index = state.projects.findIndex(p => p.id === task.projectId);
    const project = state.projects[index];

    if (
      !project ||
      ![task.title, body, project.name, task.tag].some(text => text.toLowerCase().includes(query))
    )
      return [];

    return [{ task, body, index, project }];
  });

  if (!notes.length)
    return (
      <p className="library-empty">
        {query ? 'No matching notes.' : 'Add notes to a task to see them here.'}
      </p>
    );

  return (
    <div className="library-grid">
      {notes.map(({ task, body, index, project }) => (
        <button
          type="button"
          key={task.id}
          className="folder-card note-card"
          onContextMenu={e => menu(e, task, () => onEdit(task.id))}
          style={accent(index)}
          onClick={() => onEdit(task.id)}
        >
          <span className="library-row">
            <FileText size={16} />
            <span>{project.name}</span>
            <ArrowUpRight className="folder-arrow" size={16} />
          </span>
          <strong>{task.title}</strong>
          <span className="note-excerpt">{noteExcerpt(body)}</span>
        </button>
      ))}
    </div>
  );
}

interface LibraryProps {
  notes: boolean;
  onOpen: (project: Project) => void;
  onEdit: (id: string) => void;
  onCreate: (name: string) => Promise<void>;
}

type ToolbarMode = 'search' | 'create';

function ProjectTools({
  search,
  onSearch,
  onCreate,
}: {
  search: string;
  onSearch: (value: string) => void;
  onCreate: LibraryProps['onCreate'];
}) {
  const { state } = useFocused();
  const [mode, setMode] = useState<ToolbarMode | null>(null);
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const previous = useRef<ToolbarMode | null>(null);
  const creating = mode === 'create';
  const name = draft.trim();

  const duplicate =
    creating &&
    name.length > 0 &&
    state.projects.some(p => p.name.toLowerCase() === name.toLowerCase());

  const Icon = creating ? FolderPlus : Search;

  const cancel = () => {
    setMode(null);
    setDraft('');
    onSearch('');
  };

  useLayoutEffect(() => {
    if (mode) input.current?.focus();
    else if (previous.current) {
      const trigger = previous.current === 'search' ? searchButton : createButton;
      trigger.current?.focus();
    }

    previous.current = mode;
  }, [mode]);

  return (
    <div className="library-tools project-tools" data-mode={mode}>
      <h1>
        Projects <span>{state.projects.length}</span>
      </h1>
      {mode && (
        <form
          className="project-field"
          onSubmit={async e => {
            e.preventDefault();

            if (creating && name && !duplicate) await onCreate(name);
          }}
          onKeyDown={e => {
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              e.stopPropagation();
              e.preventDefault();
              cancel();
            }
          }}
        >
          <Icon size={16} />
          <input
            ref={input}
            aria-label={creating ? 'New project' : 'Search projects'}
            placeholder={creating ? 'Project name' : 'Search projects'}
            maxLength={creating ? 64 : undefined}
            aria-invalid={duplicate}
            value={creating ? draft : search}
            onChange={e => (creating ? setDraft(e.target.value) : onSearch(e.target.value))}
          />
          {creating && (
            <button className="btn btn-primary" type="submit" disabled={!name || duplicate}>
              Create
            </button>
          )}
          <button
            className="icon-btn"
            aria-label={creating ? 'Cancel creation' : 'Close search'}
            title="Cancel (Esc)"
            type="button"
            onClick={cancel}
          >
            <X size={16} />
          </button>
        </form>
      )}
      <div className="project-actions" aria-hidden={!!mode}>
        <button
          ref={searchButton}
          disabled={!!mode}
          type="button"
          className="icon-btn"
          aria-label="Search projects"
          title="Search projects"
          onClick={() => setMode('search')}
        >
          <Search size={17} />
        </button>
        <button
          ref={createButton}
          disabled={!!mode}
          aria-label="New project"
          type="button"
          className="btn btn-primary"
          onClick={() => setMode('create')}
        >
          <Plus size={15} />
          New project
        </button>
      </div>
      {duplicate && <span role="status">Name already in use</span>}
    </div>
  );
}

export function ProjectLibrary({ notes, onOpen, onEdit, onCreate }: LibraryProps) {
  const { state } = useFocused();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();

  const projects = state.projects
    .map((project, index) => ({ project, index }))
    .filter(({ project }) => project.name.toLowerCase().includes(query));

  return (
    <div className="project-library">
      {notes ? (
        <div className="library-tools">
          <h1>Notes</h1>
          <label className="library-search">
            <Search size={15} />
            <input
              type="search"
              aria-label="Search notes"
              placeholder="Search notes"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </label>
        </div>
      ) : (
        <ProjectTools search={search} onSearch={setSearch} onCreate={onCreate} />
      )}
      {notes ? (
        <NoteCards query={query} onEdit={onEdit} />
      ) : (
        <div className="library-grid">
          {projects.map(({ project, index }) => (
            <FolderCard
              key={project.id}
              project={project}
              index={index}
              onOpen={() => onOpen(project)}
            />
          ))}
          {!projects.length && <p className="library-empty">No matching projects.</p>}
        </div>
      )}
    </div>
  );
}
