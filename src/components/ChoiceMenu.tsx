import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';

interface ChoiceProps {
  label: string;
  className: string;
  children: ReactNode;
  value: string;
  options: { id: string; label: string; icon: ReactNode; detail?: string }[];
  onChange: (id: string) => Promise<void>;
}

export function ChoiceMenu({ label, className, children, options, value, onChange }: ChoiceProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const button = trigger.current;
    const list = panel.current;

    if (!open || !list || !button) return undefined;

    const rect = button.getBoundingClientRect();
    const above = rect.top - 12;
    const below = window.innerHeight - rect.bottom - 12;
    const up = below < 230 && above > below;
    list.style.width = Math.min(window.innerWidth - 16, Math.max(240, rect.width)) + 'px';

    list.style.left =
      Math.max(8, Math.min(rect.left, window.innerWidth - list.offsetWidth - 8)) + 'px';

    list.style.maxHeight = Math.min(285, up ? above : below) + 'px';

    if (up) list.style.bottom = window.innerHeight - rect.top + 5 + 'px';
    else list.style.top = rect.bottom + 5 + 'px';

    const selected =
      list.querySelector<HTMLButtonElement>('[aria-selected=true]') ?? list.querySelector('button');

    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: 'nearest' });

    const dismiss = (e: Event) => {
      if (e.target instanceof Node && !list.contains(e.target) && !button.contains(e.target))
        setOpen(false);
    };

    const controller = new AbortController();
    const opts = { capture: true, signal: controller.signal };
    document.addEventListener('pointerdown', dismiss, opts);
    document.addEventListener('focusin', dismiss, opts);
    document.addEventListener('scroll', dismiss, opts);
    window.addEventListener('resize', () => setOpen(false), opts);
    window.addEventListener('blur', () => setOpen(false), { signal: controller.signal });

    return () => controller.abort();
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };

  const handleKey = (event: KeyboardEvent) => {
    if (event.key === 'Tab') {
      close();

      return;
    }

    if (!['Escape', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.stopPropagation();
    event.preventDefault();

    if (event.key === 'Escape') {
      close();

      return;
    }

    const items = Array.from(panel.current?.querySelectorAll('button') ?? []);
    const current = items.findIndex(item => item === document.activeElement);
    let next = current + (event.key === 'ArrowUp' ? -1 : 1);

    if (event.key === 'Home') next = 0;

    if (event.key === 'End') next = items.length - 1;
    items[(next + items.length) % items.length]?.focus();
  };

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={className}
        aria-haspopup="listbox"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        onClick={() => setOpen(v => !v)}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            className="choice-panel"
            id={id}
            ref={panel}
            role="listbox"
            aria-label={label}
            onKeyDown={handleKey}
            onClick={e => e.stopPropagation()}
          >
            {options.map(option => (
              <button
                type="button"
                key={option.id}
                value={option.id}
                role="option"
                tabIndex={-1}
                aria-selected={option.id === value}
                title={option.label}
                onClick={async () => {
                  close();

                  if (option.id !== value) await onChange(option.id);
                }}
              >
                {option.icon}
                <span className="tag-text">{option.label}</span>
                {option.detail && <small className="tag-text">{option.detail}</small>}
                {option.id === value && <Check size={14} />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
