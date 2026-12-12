import { useProjectMenu } from './WorkspaceActions';
import { useEffect, useState } from 'react';
import { TabContent } from './shell/TabContent';
import type { NavTab } from './shell/NavBar';
import { Clock, Shield, ChevronRight, ArrowLeft } from 'lucide-react';
import type { Project, TaskItem } from '../../shared/types';
import { useFocused } from '../context/FocusedContext';
import { getTagColor } from '../utils/tags';
import { compareOpenTasks } from '../utils/tasks';
import { NewItem } from './NewItem';
import { LibraryTabs, type WorkspacePage } from './LibraryTabs';
import type { CSSProperties, ReactNode } from 'react';
import { useBoardDrag } from '../hooks/useBoardDrag';
import { BoardCard } from './BoardCard';
import { ProjectLibrary } from './ProjectLibrary';
import { TaskEditorCard } from './TaskEditorCard';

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

  const style: CSSProperties & { '--accent': string } = { '--accent': getTagColor(tag) };

  const items = tasks
    .filter(t => t.tag === tag)
    .toSorted((a, b) => Number(a.completed) - Number(b.completed) || compareOpenTasks(a, b));

  return (
    <section className="board-column" style={style} data-column={tag}>
      <h2>
        <span className="p-dot" />
        <span title={tag || 'Unsorted'}>{tag || 'Unsorted'}</span>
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
  const drag = useBoardDrag();
  const lists = Array.from(new Set(['', ...project.lists, ...tasks.map(t => t.tag)]));

  return (
    <div className="board-lists" {...drag}>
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

interface WorkspaceProps {
  settingsOpen: boolean;
  page: WorkspacePage;
  setPage: (page: WorkspacePage) => void;
  tab: NavTab;
  onTab: (tab: NavTab) => void;
  checklist: ReactNode;
}

export function ProjectBoard({
  settingsOpen,
  page,
  setPage,
  checklist,
  tab,
  onTab,
}: WorkspaceProps) {
  const { state, actions } = useFocused();
  const menu = useProjectMenu();
  const [editing, setEditing] = useState<string | null>(null);
  const project = state.projects.find(p => p.id === state.selectedProjectId);
  const task = state.tasks.find(t => t.id === editing);
  const owner = state.projects.find(p => p.id === task?.projectId);
  const dashboard = !checklist && page === 'board' && tab !== 'tasks';
  const onBoard = !dashboard && page === 'board' && project;
  const showChecklist = Boolean(checklist && onBoard && !task);

  useEffect(() => {
    if (showChecklist) return undefined;

    const key = (e: KeyboardEvent) => {
      if (settingsOpen || e.key !== 'Escape' || e.defaultPrevented) return;

      if (editing) setEditing(null);
      else if (dashboard) onTab('tasks');
      else if (page !== 'board') {
        onTab('tasks');
        setPage('board');
      } else setPage('projects');
    };

    window.addEventListener('keydown', key);

    return () => window.removeEventListener('keydown', key);
  }, [editing, page, settingsOpen, showChecklist, setPage, dashboard, onTab]);

  if (showChecklist) return checklist;

  return (
    <main className={checklist ? 'board narrow-workspace' : 'board'}>
      <header className="workspace-nav">
        <LibraryTabs page={page} onOpen={setPage} />
        {!checklist && <ChevronRight size={16} />}
        {onBoard ? (
          <h1 onContextMenu={e => menu(e, project)}>{project.name}</h1>
        ) : (
          <button
            type="button"
            className="current-board"
            onClick={() => {
              onTab('tasks');
              setPage('board');
            }}
          >
            {checklist ? (
              <>
                <ArrowLeft size={15} />
                Tasks
              </>
            ) : (
              project?.name
            )}
          </button>
        )}
        {!checklist && (
          <div className="workspace-modes">
            {(['focus', 'guard'] as const).map(mode => {
              const Icon = mode === 'focus' ? Clock : Shield;

              return (
                <button
                  type="button"
                  key={mode}
                  aria-pressed={dashboard && mode === tab}
                  onClick={() => {
                    setPage('board');
                    onTab(mode);
                  }}
                >
                  <Icon size={16} />
                  {mode === 'focus' ? 'Focus' : 'Guard'}
                </button>
              );
            })}
          </div>
        )}
      </header>
      {dashboard && (
        <div className="workspace-dashboard" key={tab}>
          <TabContent tab={tab} expanded />
        </div>
      )}
      {onBoard && <BoardLists key={project.id} project={project} onEdit={setEditing} />}
      {!dashboard && !onBoard && (
        <ProjectLibrary
          key={page}
          notes={page === 'notes'}
          onEdit={setEditing}
          onOpen={async p => {
            await actions.editProject({ op: 'select', id: p.id });
            onTab('tasks');
            setPage('board');
          }}
          onCreate={async name => {
            await actions.editProject({ op: 'create', name });
            onTab('tasks');
            setPage('board');
          }}
        />
      )}
      {task && owner && (
        <div className="overlay-backdrop" role="presentation" onClick={() => setEditing(null)}>
          <dialog
            open
            className="board-editor"
            onClick={e => e.stopPropagation()}
            aria-label="Edit task"
          >
            <TaskEditorCard
              key={task.id}
              task={task}
              allTags={Array.from(
                new Set([
                  ...owner.lists,
                  ...state.tasks.filter(t => t.projectId === owner.id && t.tag).map(t => t.tag),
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
