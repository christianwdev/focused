import { Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useFocused } from '../context/FocusedContext';
import { getTagColor } from '../utils/tags';
import { NewItem } from './NewItem';

interface FilterProps {
  tags: string[];
  selectedTag: string | null;
  onSelect: (tag: string | null) => void;
}

export function ListFilters({ tags, selectedTag, onSelect }: FilterProps) {
  const { actions } = useFocused();
  const [creating, setCreating] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (creating) root.current?.querySelector('input')?.focus();
    else
      root.current
        ?.querySelector('.active')
        ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [creating, selectedTag]);

  return (
    <div ref={root} className="list-filters">
      {creating ? (
        <NewItem
          label="New list"
          onCancel={() => setCreating(false)}
          maxLength={24}
          existing={['Unsorted', ...tags]}
          onAdd={async name => {
            await actions.editProject({ op: 'addList', name });
            onSelect(name);
            setCreating(false);
          }}
        />
      ) : (
        <div className="project-filter-strip">
          <button
            type="button"
            className={selectedTag === null ? 'chip active' : 'chip'}
            aria-pressed={selectedTag === null}
            onClick={() => onSelect(null)}
          >
            All
          </button>
          {(tags.length ? ['', ...tags] : []).map(tag => (
            <button
              key={tag}
              type="button"
              className={'chip' + (selectedTag === tag ? ' active' : '')}
              aria-pressed={selectedTag === tag}
              onClick={() => onSelect(selectedTag === tag ? null : tag)}
            >
              <span className="p-dot" style={{ background: getTagColor(tag) }} />
              <span className="tag-text" title={tag || 'Unsorted'}>
                {tag || 'Unsorted'}
              </span>
            </button>
          ))}
        </div>
      )}
      <button
        className="list-create"
        type="button"
        aria-expanded={creating}
        aria-label={creating ? 'Cancel new list' : 'Create list'}
        onClick={() => setCreating(v => !v)}
      >
        {creating ? (
          <X size={15} />
        ) : (
          <>
            <Plus size={14} />
            List
          </>
        )}
      </button>
    </div>
  );
}
