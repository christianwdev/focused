import { useProjectMenu } from './WorkspaceActions';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Folder, Inbox, Folders, FileText } from 'lucide-react';
import { useFocused } from '../context/FocusedContext';

type LibraryPage = 'projects' | 'notes';

export type WorkspacePage = 'board' | LibraryPage;

export type OpenLibrary = (page: LibraryPage) => void;

export function LibraryTabs({ page, onOpen }: { page: WorkspacePage; onOpen: OpenLibrary }) {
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
        Projects
      </button>
      <button
        type="button"
        title="Notes"
        aria-label="Notes"
        aria-pressed={page === 'notes'}
        onClick={() => onOpen('notes')}
      >
        <FileText size={16} />
        Notes
      </button>
    </>
  );
}

export function ProjectSwitcher({ onOpen }: { onOpen: OpenLibrary }) {
  const { state, actions, openTasks } = useFocused();
  const menu = useProjectMenu();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const name = state.projects.find(p => p.id === state.selectedProjectId)?.name ?? 'Inbox';

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return undefined;
    const el = root.current;
    el?.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus();

    const dismiss = (e: Event) => {
      if (e.target instanceof Node && !el?.contains(e.target)) setOpen(false);
    };

    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss, true);

    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss, true);
    };
  }, [open]);

  return (
    <div
      ref={root}
      onKeyDown={e => {
        if (open && e.key === 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          close();

          return;
        }

        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();

        if (!open) {
          setOpen(true);

          return;
        }

        const items = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>('.project-menu button'),
        );

        const current = items.findIndex(item => item === document.activeElement);
        let next = current + (e.key === 'ArrowUp' ? -1 : 1);

        if (e.key === 'Home') next = 0;

        if (e.key === 'End') next = items.length - 1;
        items[(next + items.length) % items.length]?.focus();
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="nav-item active project-select"
        title={name + ' · Switch project or open Projects and Notes'}
        aria-label={
          name +
          ', ' +
          String(openTasks.length) +
          ' open tasks. Switch project or open Projects and Notes'
        }
        aria-expanded={open}
        aria-controls={open ? 'project-options' : undefined}
        onContextMenu={e => {
          const project = state.projects.find(p => p.id === state.selectedProjectId);

          if (project) menu(e, project);
        }}
        value={state.selectedProjectId}
        onClick={() => setOpen(v => !v)}
      >
        {state.selectedProjectId ? <Folder size={13} /> : <Inbox size={13} />}
        <span className="tag-text">{name}</span>
        <span className="nav-pill">{openTasks.length}</span>
        <ChevronDown size={12} className="project-caret" />
      </button>
      {open && (
        <nav className="project-menu" id="project-options" aria-label="Project navigation">
          <div className="project-options">
            {state.projects.map(p => (
              <button
                type="button"
                key={p.id}
                value={p.id}
                className="picker-option"
                aria-current={p.id === state.selectedProjectId}
                title={p.name}
                onContextMenu={e => menu(e, p)}
                onClick={async () => {
                  close();

                  if (p.id !== state.selectedProjectId)
                    await actions.editProject({ op: 'select', id: p.id });
                }}
              >
                {p.id ? <Folder size={15} /> : <Inbox size={15} />}
                <span className="tag-text">{p.name}</span>
                {p.id === state.selectedProjectId && <Check size={14} />}
              </button>
            ))}
          </div>
          <div className="project-links">
            <LibraryTabs page="board" onOpen={onOpen} />
          </div>
        </nav>
      )}
    </div>
  );
}
