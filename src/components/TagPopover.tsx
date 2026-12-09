import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Tag } from 'lucide-react';

interface TagPopoverProps {
  anchorRect: DOMRect;
  currentTag: string;
  allTags: string[];
  getTagColor: (tag: string) => string;
  onSelect: (tag: string) => void;
  onClose: () => void;
}

export const TagPopover: React.FC<TagPopoverProps> = ({
  anchorRect,
  currentTag,
  allTags,
  getTagColor,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const popRef = useRef<HTMLDivElement | null>(null);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^#/, '');
    const matches = allTags.filter(t => t.toLowerCase().includes(q));
    const exact = matches.some(t => t.toLowerCase() === q);
    const items: Array<{ label: string; isNew: boolean }> = matches.map(t => ({
      label: t,
      isNew: false,
    }));
    if (q.length > 0 && !exact) {
      items.push({ label: q, isNew: true });
    }
    return items.slice(0, 7);
  }, [query, allTags]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // Dismiss on outside mousedown or Escape or scroll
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
  const estHeight = Math.min(240, 48 + Math.max(1, options.length) * 30);
  const spaceBelow = window.innerHeight - anchorRect.bottom;
  const openUp = spaceBelow < estHeight + 12 && anchorRect.top > estHeight;

  const left = Math.max(10, Math.min(anchorRect.left, window.innerWidth - width - 10));
  const top = openUp
    ? Math.max(10, anchorRect.top - estHeight - 5)
    : Math.min(window.innerHeight - estHeight - 10, anchorRect.bottom + 5);

  return (
    <div
      ref={popRef}
      className="floating-tag-dropdown"
      style={{ top, left, width }}
      onClick={e => e.stopPropagation()}
    >
      <div className="picker-input-row">
        <Tag size={11} color="#555b68" />
        <input
          autoFocus
          className="picker-input"
          placeholder="Search or create tag..."
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' && options.length > 0) {
              e.preventDefault();
              setActiveIndex(i => (i + 1) % options.length);
            } else if (e.key === 'ArrowUp' && options.length > 0) {
              e.preventDefault();
              setActiveIndex(i => (i - 1 + options.length) % options.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              const picked = options[activeIndex];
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
        {options.length === 0 ? (
          <div className="muted" style={{ padding: '6px 8px', fontSize: 11 }}>
            Type a project name to create...
          </div>
        ) : (
          options.map((opt, idx) => (
            <button
              key={`${opt.label}-${opt.isNew}`}
              type="button"
              className={`picker-option ${idx === activeIndex ? 'selected' : ''}`}
              onClick={() => onSelect(opt.label)}
            >
              <span className="p-dot" style={{ background: getTagColor(opt.label) }} />
              <span>{opt.isNew ? `Create "${opt.label}"` : opt.label}</span>
              {currentTag === opt.label && <Check size={11} style={{ marginLeft: 'auto' }} />}
            </button>
          ))
        )}
      </div>
    </div>
  );
};
