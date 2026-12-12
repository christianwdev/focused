import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  CheckCircle2,
  Circle,
  FolderOpen,
  Pause,
  Pencil,
  Play,
  Star,
  StarOff,
  Trash2,
} from 'lucide-react';
import type { Project, TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { useActionMenu, type MenuAction } from './ActionMenu';

interface ProjectChange {
  id: string;
  op: 'rename' | 'delete';
}

const ProjectContext = createContext<(e: MouseEvent, p: Project) => void>(() => {});

export function useProjectMenu() {
  return useContext(ProjectContext);
}

function ProjectDialog({
  project,
  op,
  close,
}: {
  project: Project;
  op: ProjectChange['op'];
  close: () => void;
}) {
  const { state, actions } = useFocused();
  const [name, setName] = useState(project.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  const deleting = op === 'delete';
  const count = state.tasks.filter(t => t.projectId === project.id).length;

  const duplicate = state.projects.some(
    p => p.id !== project.id && p.name.toLowerCase() === name.trim().toLowerCase(),
  );

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector('input')?.select();

    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="project-dialog"
      aria-labelledby="project-heading"
      onCancel={close}
      onKeyDown={e => e.stopPropagation()}
    >
      <form
        onSubmit={async e => {
          e.preventDefault();

          if (busy || (!deleting && (!name.trim() || duplicate))) return;
          setBusy(true);

          try {
            if (deleting) await actions.editProject({ op: 'delete', id: project.id });
            else await actions.editProject({ op: 'rename', id: project.id, name: name.trim() });
            close();
          } catch {
            setBusy(false);
            setError('Could not save the change. Try again.');
          }
        }}
      >
        <h2 id="project-heading">
          {deleting ? 'Delete “' + project.name + '”?' : 'Rename project'}
        </h2>
        {deleting ? (
          <p>
            {count
              ? 'All tasks and notes will move to Inbox with their tags and tracked time. Empty lists will be removed.'
              : 'This project and its empty lists will be removed.'}
          </p>
        ) : (
          <input
            className="text-input"
            aria-label="Project name"
            maxLength={64}
            value={name}
            onChange={e => setName(e.target.value)}
          />
        )}
        {!deleting && duplicate && <span role="alert">Name already in use</span>}
        {error && <span role="alert">{error}</span>}
        <footer>
          <button type="button" className="btn btn-ghost" onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            className={deleting ? 'btn btn-danger' : 'btn btn-primary'}
            disabled={
              busy || (!deleting && (!name.trim() || duplicate || name.trim() === project.name))
            }
          >
            {deleting ? 'Delete project' : 'Save'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export function ProjectActions({
  children,
  onBoard,
}: {
  children: ReactNode;
  onBoard: () => void;
}) {
  const { state, actions } = useFocused();
  const menu = useActionMenu();
  const [change, setChange] = useState<ProjectChange | null>(null);
  const current = state.projects.find(p => p.id === change?.id);

  const open = (e: MouseEvent, p: Project) => {
    const items: MenuAction[] = [
      {
        label: 'Open project',
        icon: FolderOpen,
        run: async () => {
          await actions.editProject({ op: 'select', id: p.id });
          onBoard();
        },
      },
    ];

    if (p.id)
      items.push(
        { label: 'Rename project', icon: Pencil, run: () => setChange({ op: 'rename', id: p.id }) },
        {
          label: 'Delete project',
          icon: Trash2,
          danger: true,
          run: () => setChange({ op: 'delete', id: p.id }),
        },
      );
    menu(e, items);
  };

  return (
    <ProjectContext.Provider value={open}>
      {children}
      {change && current && (
        <ProjectDialog
          key={current.id}
          project={current}
          op={change.op}
          close={() => setChange(null)}
        />
      )}
    </ProjectContext.Provider>
  );
}

export function useTaskMenu() {
  const { actions, state } = useFocused();
  const menu = useActionMenu();

  return (e: MouseEvent, task: TaskItem, edit: () => void) => {
    const running = state.timer.running && state.timer.activeTaskId === task.id;
    const items: MenuAction[] = [{ label: 'Edit task', icon: Pencil, run: edit }];

    if (!task.completed)
      items.push(
        {
          label: running ? 'Pause timer' : 'Focus task',
          icon: running ? Pause : Play,
          run: running ? actions.pauseTimer : () => actions.startTimer(task.id),
        },
        {
          label: task.pinned ? 'Unpin priority' : 'Star as priority',
          icon: task.pinned ? StarOff : Star,
          run: () => actions.updateTask(task.id, { pinned: !task.pinned }),
        },
      );

    items.push({
      label: task.completed ? 'Mark incomplete' : 'Complete task',
      icon: task.completed ? Circle : CheckCircle2,
      run: () => actions.updateTask(task.id, { completed: !task.completed }),
    });

    menu(e, items);
  };
}
