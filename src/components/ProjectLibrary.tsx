import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ArrowUpRight, FileText, Folder, Inbox, Search } from 'lucide-react';
import type { Project } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { parseTaskNotes } from '../utils/taskNotes';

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
  const tasks = state.tasks.filter(task => task.projectId === project.id);
  const done = tasks.filter(task => task.completed).length;
  const notes = tasks.filter(task => parseTaskNotes(task.notes).body.trim()).length;
  const progress = tasks.length ? Math.round((100 * done) / tasks.length) : 0;
  const Icon = project.id ? Folder : Inbox;
  const current = project.id === state.selectedProjectId;

  return (
    <button
      type="button"
      className="folder-card"
      aria-pressed={current}
      onClick={onOpen}
      style={accent(index)}
    >
      <span className="library-row">
        <span className="folder-icon">
          <Icon size={21} />
        </span>
        {current && <span className="current-project">Current</span>}
        <ArrowUpRight className="folder-arrow" size={17} />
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
  );
}

function NoteCards({ query, onEdit }: { query: string; onEdit: (id: string) => void }) {
  const { state } = useFocused();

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

function noteExcerpt(body: string) {
  return body
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .trim();
}

interface LibraryProps {
  notes: boolean;
  onOpen: (project: Project) => void;
  onEdit: (id: string) => void;
  children: ReactNode;
}

export function ProjectLibrary({ notes, onOpen, onEdit, children }: LibraryProps) {
  const { state } = useFocused();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const label = notes ? 'Search notes' : 'Search projects';

  const projects = state.projects
    .map((project, index) => ({ project, index }))
    .filter(({ project }) => project.name.toLowerCase().includes(query));

  return (
    <div className="project-library">
      <div className="library-tools">
        <h1>{notes ? 'Notes' : 'Projects'}</h1>
        <label className="library-search">
          <Search size={15} />
          <input
            type="search"
            aria-label={label}
            placeholder={label}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        {!notes && children}
      </div>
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
