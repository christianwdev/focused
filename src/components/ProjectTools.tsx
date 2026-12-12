import { useLayoutEffect, useRef, useState } from 'react';
import { FolderPlus, Plus, Search, X } from 'lucide-react';
import { useFocused } from '../context/FocusedContext';

type ToolbarMode = 'search' | 'create';

export function ProjectTools({
  search,
  onSearch,
  onCreate,
}: {
  search: string;
  onSearch: (value: string) => void;
  onCreate: (name: string) => Promise<void>;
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
