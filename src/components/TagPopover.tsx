import { useEffect, useRef, useState } from 'react';
import { Check, Tag } from 'lucide-react';

interface TagPopoverProps {
  anchorRect: DOMRect;
  currentTag: string;
  allTags: string[];
  getTagColor: (tag: string) => string;
  onSelect: (tag: string) => void;
  onClose: () => void;
}

export function TagPopover({
  anchorRect,
  currentTag,
  allTags,
  getTagColor,
  onSelect,
  onClose,
}: TagPopoverProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const popRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const normalizedQuery = query.trim().toLowerCase().replace(/^#/, '');
  const matches = allTags.filter(t => t.toLowerCase().includes(normalizedQuery));
  const exact = matches.some(t => t.toLowerCase() === normalizedQuery);

  const options: Array<{ label: string; isNew: boolean }> = matches.map(t => ({
    label: t,
    isNew: false,
  }));

  if (normalizedQuery.length > 0 && !exact) {
    options.push({ label: normalizedQuery, isNew: true });
  }

  const visibleOptions = options.slice(0, 7);

  const safeIndex =
    visibleOptions.length > 0 ? Math.min(activeIndex, visibleOptions.length - 1) : 0;

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (popRef.current && e.target instanceof Node && !popRef.current.contains(e.target)) {
        onClose();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  const width = 216;
  const estHeight = Math.min(240, 48 + Math.max(1, visibleOptions.length) * 30);
  const spaceBelow = window.innerHeight - anchorRect.bottom;
  const openUp = spaceBelow < estHeight + 12 && anchorRect.top > estHeight;
  const left = Math.max(10, Math.min(anchorRect.left, window.innerWidth - width - 10));

  const top = openUp
    ? Math.max(10, anchorRect.top - estHeight - 5)
    : Math.min(window.innerHeight - estHeight - 10, anchorRect.bottom + 5);

  return (
    <div
      ref={popRef}
      className={`floating-tag-dropdown ${openUp ? 'open-up' : ''}`}
      style={{ top, left, width }}
      onClick={e => e.stopPropagation()}
    >
      <div className="picker-input-row">
        <Tag size={11} color="var(--text-muted)" />
        <input
          ref={inputRef}
          className="picker-input"
          aria-label="Search or create project tag"
          placeholder="Search or create tag..."
          maxLength={24}
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' && visibleOptions.length > 0) {
              e.preventDefault();
              setActiveIndex(i => (i + 1) % visibleOptions.length);
            } else if (e.key === 'ArrowUp' && visibleOptions.length > 0) {
              e.preventDefault();
              setActiveIndex(i => (i - 1 + visibleOptions.length) % visibleOptions.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              const picked = visibleOptions[safeIndex];

              if (picked) onSelect(picked.label);
            }
          }}
        />
        {currentTag && (
          <button type="button" className="picker-clear-btn" onClick={() => onSelect('')}>
            Clear
          </button>
        )}
      </div>

      <div className="picker-list">
        {visibleOptions.length === 0 ? (
          <div className="muted picker-empty">Type a project name to create...</div>
        ) : (
          visibleOptions.map((opt, idx) => (
            <button
              key={`${opt.label}-${String(opt.isNew)}`}
              type="button"
              className={`picker-option ${idx === safeIndex ? 'selected' : ''}`}
              onClick={() => onSelect(opt.label)}
            >
              <span className="p-dot" style={{ background: getTagColor(opt.label) }} />
              <span className="tag-text" title={opt.label}>
                {opt.isNew ? `Create "${opt.label}"` : opt.label}
              </span>
              {currentTag === opt.label && <Check size={11} className="picker-check-icon" />}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
