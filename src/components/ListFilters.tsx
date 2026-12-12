import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useFocused } from '../context/FocusedContext';
import { getTagColor } from '../utils/tags';
import { NewItem } from './NewItem';

interface FilterProps {
  tags: string[];
  selectedTag: string | null;
  onSelect: (tag: string | null) => void;
}

const visibleLimit = 3;

function ListChoice({
  tag,
  active,
  onPick,
  menu = false,
}: {
  tag: string;
  active: boolean;
  onPick: () => void;
  menu?: boolean;
}) {
  const style: CSSProperties & { '--tag-color': string } = { '--tag-color': getTagColor(tag) };
  const label = tag || 'Unsorted';

  return (
    <button
      type="button"
      className={menu ? 'picker-option' : 'chip' + (active ? ' active' : '')}
      aria-pressed={active}
      onClick={onPick}
      style={style}
    >
      <span className="p-dot" />
      <span className="tag-text" title={label}>
        {label}
      </span>
      {menu && active && <Check size={13} />}
    </button>
  );
}

export function ListFilters({ tags, selectedTag, onSelect }: FilterProps) {
  const { actions } = useFocused();
  const [mode, setMode] = useState<'closed' | 'lists' | 'create'>('closed');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const lists = tags.length ? ['', ...tags] : [];
  const overflow = lists.length > visibleLimit;
  const visible = overflow ? tags.slice(0, visibleLimit) : lists;

  if (overflow && selectedTag !== null && !visible.includes(selectedTag))
    visible[visibleLimit - 1] = selectedTag;

  function close() {
    setMode('closed');
    trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (mode === 'closed') return undefined;
    const el = root.current;

    if (mode === 'create') {
      el?.querySelector('input')?.focus();

      return undefined;
    }

    const menu = el?.querySelector('.list-menu');

    const current =
      menu?.querySelector<HTMLButtonElement>('[aria-pressed=true]') ??
      menu?.querySelector('button');

    current?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: 'nearest' });
    menu?.scrollIntoView({ block: 'nearest' });

    const dismiss = (e: Event) => {
      if (e.target instanceof Node && !el?.contains(e.target)) setMode('closed');
    };

    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss, true);

    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss, true);
    };
  }, [mode]);

  const creating = mode === 'create';
  const more = overflow && !creating;
  const action = more ? 'All lists and new list' : 'Create list';
  const label = creating ? 'Cancel new list' : action;
  const nextMode = overflow ? 'lists' : 'create';

  return (
    <div
      className="list-filters"
      ref={root}
      onKeyDown={e => {
        if (e.key === 'Escape' && mode !== 'closed') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      {creating ? (
        <NewItem
          label="New list"
          onCancel={close}
          maxLength={24}
          existing={['Unsorted', ...tags]}
          onAdd={async name => {
            await actions.editProject({ op: 'addList', name });
            onSelect(name);
            close();
          }}
        />
      ) : (
        <div className="project-filter-strip">
          <button
            type="button"
            className={selectedTag === null ? 'chip active' : 'chip'}
            aria-pressed={selectedTag === null}
            onClick={() => {
              setMode('closed');
              onSelect(null);
            }}
          >
            All
          </button>
          {visible.map(tag => (
            <ListChoice
              key={tag}
              tag={tag}
              active={selectedTag === tag}
              onPick={() => {
                setMode('closed');
                onSelect(selectedTag === tag ? null : tag);
              }}
            />
          ))}
        </div>
      )}
      <button
        type="button"
        ref={trigger}
        className={more ? 'list-more' : 'list-create'}
        title={label}
        aria-label={label}
        aria-expanded={mode !== 'closed'}
        onClick={() => setMode(mode === 'closed' ? nextMode : 'closed')}
      >
        {creating && <X size={14} />}
        {more && (
          <>
            <span>+{lists.length - visible.length}</span>
            <ChevronDown size={13} />
          </>
        )}
        {!creating && !more && <Plus size={15} />}
      </button>
      {mode === 'lists' && (
        <div className="list-menu" role="group" aria-label="Project lists">
          <div className="list-options">
            {lists.map(tag => (
              <ListChoice
                key={tag}
                tag={tag}
                menu
                active={selectedTag === tag}
                onPick={() => {
                  onSelect(tag);
                  close();
                }}
              />
            ))}
          </div>
          <button type="button" className="list-create" onClick={() => setMode('create')}>
            <Plus size={15} />
            New list
          </button>
        </div>
      )}
    </div>
  );
}
