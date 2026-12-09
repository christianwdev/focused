import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { extractInlineHashTag, getTagColor, parseTrailingHash } from '../../utils/tags';

interface QuickAddTaskBarProps {
  inputRef: React.RefObject<HTMLInputElement>;
  allTags: string[];
  selectedTag: string;
  onAddTask: (title: string, tag: string) => Promise<void>;
}

export const QuickAddTaskBar: React.FC<QuickAddTaskBarProps> = ({
  inputRef,
  allTags,
  selectedTag,
  onAddTask,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [pendingTag, setPendingTag] = useState('');
  const [acIndex, setAcIndex] = useState(0);

  const hashMatch = useMemo(() => parseTrailingHash(newTitle), [newTitle]);
  const acOptions = useMemo(() => {
    if (!hashMatch) return [];
    const q = hashMatch.query;
    const matches = allTags.filter(t => t.toLowerCase().includes(q));
    const exact = matches.some(t => t.toLowerCase() === q);
    const items = matches.map(t => ({ label: t, isNew: false }));
    if (q.length > 0 && !exact) {
      items.push({ label: q, isNew: true });
    }
    return items.slice(0, 6);
  }, [hashMatch, allTags]);

  useEffect(() => {
    setAcIndex(0);
  }, [hashMatch?.query]);

  const effectivePendingTag = pendingTag || (selectedTag !== 'all' ? selectedTag : '');

  const applyAutocompleteTag = (tagLabel: string) => {
    if (!hashMatch) return;
    const before = newTitle.slice(0, hashMatch.startIndex).trimEnd();
    setNewTitle(before ? `${before} ` : '');
    setPendingTag(tagLabel);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (acOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcIndex(i => (i + 1) % acOptions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcIndex(i => (i - 1 + acOptions.length) % acOptions.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        const picked = acOptions[acIndex] ?? acOptions[0];
        if (picked) applyAutocompleteTag(picked.label);
        return;
      }
    }

    if (e.key === 'Backspace' && newTitle === '' && pendingTag) {
      setPendingTag('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { cleanTitle, extractedTag } = extractInlineHashTag(newTitle);
    if (!cleanTitle) return;
    await onAddTask(cleanTitle, extractedTag ?? effectivePendingTag);
    setNewTitle('');
    setPendingTag('');
  };

  return (
    <div className="command-add-wrap">
      <form className="command-add" onSubmit={e => void handleSubmit(e)}>
        <div className="command-add-row">
          <Plus size={14} color="#555b68" />
          <input
            ref={inputRef}
            className="command-input"
            placeholder="Add task... type # to tag"
            value={newTitle}
            onChange={e => setNewTitle(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          {effectivePendingTag && (
            <span className="pending-tag-pill">
              <span className="p-dot" style={{ background: getTagColor(effectivePendingTag) }} />
              {effectivePendingTag}
              {pendingTag && (
                <button
                  type="button"
                  className="pending-tag-x"
                  onClick={() => setPendingTag('')}
                  title="Clear tag"
                >
                  <X size={10} />
                </button>
              )}
            </span>
          )}
          <button
            type="submit"
            className="command-submit"
            disabled={!newTitle.trim()}
            title="Add (Enter)"
          >
            <Plus size={13} strokeWidth={2.5} />
          </button>
        </div>
      </form>

      {acOptions.length > 0 && (
        <div className="ac-popover">
          <div className="ac-hint">
            <span>Projects</span>
            <span>Tab / Enter</span>
          </div>
          {acOptions.map((opt, idx) => (
            <button
              key={`${opt.label}-${String(opt.isNew)}`}
              type="button"
              className={`picker-option ${idx === acIndex ? 'selected' : ''}`}
              onMouseDown={e => {
                e.preventDefault();
                applyAutocompleteTag(opt.label);
              }}
            >
              <span className="p-dot" style={{ background: getTagColor(opt.label) }} />
              <span>{opt.isNew ? `Create #${opt.label}` : `#${opt.label}`}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
