import type React from 'react';
import { useState } from 'react';
import { Plus, CornerDownLeft, X } from 'lucide-react';
import { extractInlineHashTag, getTagColor, parseTrailingHash } from '../../utils/tags';

interface QuickAddTaskBarProps {
  inputRef: React.RefObject<HTMLInputElement>;
  allTags: string[];
  selectedTag: string;
  onAddTask: (title: string, tag: string) => Promise<void>;
}

export function QuickAddTaskBar({
  inputRef,
  allTags,
  selectedTag,
  onAddTask,
}: QuickAddTaskBarProps) {
  const [newTitle, setNewTitle] = useState('');
  const [pendingTag, setPendingTag] = useState('');
  const [acIndex, setAcIndex] = useState(0);

  const hashMatch = parseTrailingHash(newTitle);

  const acOptions = (() => {
    if (!hashMatch) return [];

    const q = hashMatch.query;
    const matches = allTags.filter(t => t.toLowerCase().includes(q));
    const exact = matches.some(t => t.toLowerCase() === q);
    const items = matches.map(t => ({ label: t, isNew: false }));

    if (q.length > 0 && !exact) {
      items.push({ label: q, isNew: true });
    }

    return items.slice(0, 6);
  })();

  const safeAcIndex = acOptions.length > 0 ? Math.min(acIndex, acOptions.length - 1) : 0;
  const effectivePendingTag = pendingTag || selectedTag;

  const applyAutocompleteTag = (tagLabel: string) => {
    if (!hashMatch) return;

    const before = newTitle.slice(0, hashMatch.startIndex).trimEnd();
    setNewTitle(before ? `${before} ` : '');
    setPendingTag(tagLabel);
    setAcIndex(0);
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
        const picked = acOptions[safeAcIndex] ?? acOptions[0];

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
    setAcIndex(0);
  };

  return (
    <div className="command-add-wrap">
      <form className="command-add" onSubmit={handleSubmit}>
        <div className="command-add-row">
          <Plus size={14} color="var(--text-muted)" />
          <input
            ref={inputRef}
            className="command-input"
            aria-label="Add a new task"
            placeholder={effectivePendingTag ? 'Add a task…' : 'Add a task…  # to tag'}
            value={newTitle}
            onChange={e => {
              setNewTitle(e.target.value);
              setAcIndex(0);
            }}
            onKeyDown={handleKeyDown}
          />
          {effectivePendingTag && (
            <span className="pending-tag-pill">
              <span className="p-dot" style={{ background: getTagColor(effectivePendingTag) }} />
              <span className="tag-text" title={effectivePendingTag}>
                {effectivePendingTag}
              </span>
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
            <CornerDownLeft size={14} />
          </button>
        </div>
      </form>

      {acOptions.length > 0 && (
        <div className="ac-popover">
          <div className="ac-hint">
            <span>Lists</span>
            <span>Tab / Enter</span>
          </div>
          {acOptions.map((opt, idx) => (
            <button
              key={`${opt.label}-${String(opt.isNew)}`}
              type="button"
              className={`picker-option ${idx === safeAcIndex ? 'selected' : ''}`}
              onMouseDown={e => {
                e.preventDefault();
                applyAutocompleteTag(opt.label);
              }}
            >
              <span className="p-dot" style={{ background: getTagColor(opt.label) }} />
              <span className="tag-text" title={opt.label}>
                {opt.isNew ? `Create #${opt.label}` : `#${opt.label}`}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
