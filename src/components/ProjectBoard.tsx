import { useEffect, useState } from 'react';
import { Check, ChevronLeft, Folder, Minimize2, Plus } from 'lucide-react';
import type { Project, TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { getTagColor } from '../utils/tags';
import { compareOpenTasks } from '../utils/tasks';
import { TaskEditorCard } from './TaskEditorCard';

function NewItem({
  label,
  maxLength,
  onAdd,
  existing = [],
}: {
  label: string;
  maxLength: number;
  onAdd: (name: string) => Promise<void>;
  existing?: string[];
}) {
  const [value, setValue] = useState('');
  const name = value.trim();
  const duplicate = existing.some(item => item.toLowerCase() === name.toLowerCase());

  return (
    <form
      className="board-add"
      onSubmit={async e => {
        e.preventDefault();

        if (!name || duplicate) return;
        await onAdd(name);
        setValue('');
      }}
    >
      <input
        className="text-input"
        aria-label={label}
        placeholder={label}
        maxLength={maxLength}
        value={value}
        onChange={e => setValue(e.target.value)}
      />
      <button
        type="submit"
        className="btn btn-sm"
        aria-label={'Add ' + label}
        disabled={!name || duplicate}
      >
        <Plus size={14} />
      </button>
      {duplicate && <span role="status">Name already in use</span>}
    </form>
  );
}

function BoardCard({
  task,
  lists,
  onEdit,
}: {
  task: TaskItem;
  lists: string[];
  onEdit: () => void;
}) {
  const { state, actions } = useFocused();

  return (
    <article
      className="board-card"
      draggable
      onDragStart={e => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-focused-task', task.id);
      }}
    >
      <div className="board-task">
        <button
          type="button"
          className={task.completed ? 'check-ring checked' : 'check-ring'}
          aria-label={'Complete ' + task.title}
          aria-pressed={task.completed}
          onClick={() => actions.updateTask(task.id, { completed: !task.completed })}
        >
          {task.completed && <Check size={10} />}
        </button>
        <button type="button" className="board-name" onClick={onEdit}>
          {task.title}
        </button>
      </div>
      <div className="board-moves">
        <select
          aria-label="Move to list"
          value={task.tag}
          onChange={e => actions.updateTask(task.id, { tag: e.target.value })}
        >
          {lists.map(tag => (
            <option key={tag} value={tag}>
              {tag || 'Unsorted'}
            </option>
          ))}
        </select>
        {state.projects.length > 1 && (
          <select
            aria-label="Move to project"
            value={task.projectId ?? ''}
            onChange={e =>
              actions.editProject({ op: 'move', task: task.id, project: e.target.value })
            }
          >
            {state.projects.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>
    </article>
  );
}

function ListColumn({
  tag,
  tasks,
  lists,
  onEdit,
}: {
  tag: string;
  tasks: TaskItem[];
  lists: string[];
  onEdit: (id: string) => void;
}) {
  const { actions } = useFocused();
  const [over, setOver] = useState(false);

  const items = tasks
    .filter(t => t.tag === tag)
    .toSorted((a, b) => Number(a.completed) - Number(b.completed) || compareOpenTasks(a, b));

  return (
    <section
      className="board-column"
      data-over={over}
      onDragOver={e => {
        if (!e.dataTransfer.types.includes('application/x-focused-task')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={e => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
          setOver(false);
      }}
      onDrop={e => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData('application/x-focused-task');

        if (tasks.some(t => t.id === id && t.tag !== tag))
          actions.updateTask(id, { tag }).catch(console.error);
      }}
    >
      <h2>
        <span className="p-dot" style={{ background: getTagColor(tag) }} />
        {tag || 'Unsorted'}
        <small>{items.length}</small>
      </h2>
      <NewItem label="New task" maxLength={240} onAdd={title => actions.addTask(title, tag)} />
      <div className="board-cards">
        {items.map(t => (
          <BoardCard task={t} lists={lists} key={t.id} onEdit={() => onEdit(t.id)} />
        ))}
        {!items.length && <p>Drop a task here</p>}
      </div>
    </section>
  );
}

function BoardLists({ project, onEdit }: { project: Project; onEdit: (id: string) => void }) {
  const { state, actions } = useFocused();
  const tasks = state.tasks.filter(t => t.projectId === project.id);
  const lists = Array.from(new Set(['', ...project.lists, ...tasks.map(t => t.tag)]));

  return (
    <div className="board-lists">
      {lists.map(tag => (
        <ListColumn key={tag} tag={tag} tasks={tasks} lists={lists} onEdit={onEdit} />
      ))}
      <div className="board-column board-new">
        <NewItem
          label="New list"
          maxLength={24}
          existing={['Unsorted', ...lists]}
          onAdd={name => actions.editProject({ op: 'addList', name })}
        />
      </div>
    </div>
  );
}

export function ProjectBoard({ onExit }: { onExit: () => void }) {
  const { state, actions } = useFocused();
  const [overview, setOverview] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const project = state.projects.find(p => p.id === state.selectedProjectId);
  const task = state.tasks.find(t => t.id === editing);
  const showFolders = overview || !project;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;

      if (editing) setEditing(null);
      else if (!showFolders) setOverview(true);
      else onExit();
    };

    window.addEventListener('keydown', key);

    return () => window.removeEventListener('keydown', key);
  }, [editing, onExit, showFolders]);

  return (
    <main className="board">
      <header>
        {!showFolders && (
          <button className="btn" type="button" onClick={() => setOverview(true)}>
            <ChevronLeft size={14} />
            Projects
          </button>
        )}
        <h1>{showFolders ? 'Projects' : project.name}</h1>
        <button type="button" className="btn" onClick={onExit}>
          <Minimize2 size={14} />
          Back to checklist
        </button>
      </header>
      {showFolders ? (
        <div className="folder-grid">
          {state.projects.map(p => {
            const tasks = state.tasks.filter(t => t.projectId === p.id);
            const open = tasks.filter(t => !t.completed).length;

            return (
              <button
                type="button"
                key={p.id}
                className="folder-card"
                aria-pressed={p.id === state.selectedProjectId}
                onClick={async () => {
                  await actions.editProject({ op: 'select', id: p.id });
                  setOverview(false);
                }}
              >
                <Folder size={22} />
                <strong>{p.name}</strong>
                <span>
                  {open} open · {tasks.length - open} done
                </span>
              </button>
            );
          })}
          <div className="folder-card">
            <NewItem
              label="New project"
              maxLength={64}
              existing={state.projects.map(p => p.name)}
              onAdd={async name => {
                await actions.editProject({ op: 'create', name });
                setOverview(false);
              }}
            />
          </div>
        </div>
      ) : (
        <BoardLists key={project.id} project={project} onEdit={setEditing} />
      )}
      {task && project && (
        <div className="overlay-backdrop" role="presentation" onClick={() => setEditing(null)}>
          <dialog
            open
            className="board-editor"
            onClick={e => e.stopPropagation()}
            aria-label="Edit task"
          >
            <TaskEditorCard
              task={task}
              allTags={Array.from(
                new Set([
                  ...project.lists,
                  ...state.tasks.filter(t => t.projectId === project.id && t.tag).map(t => t.tag),
                ]),
              )}
              isRunningThis={state.timer.running && state.timer.activeTaskId === task.id}
              onClose={() => setEditing(null)}
            />
          </dialog>
        </div>
      )}
    </main>
  );
}
