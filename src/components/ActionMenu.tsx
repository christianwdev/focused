import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Clipboard, Copy, Redo2, Scissors, TextSelect, Undo2, type LucideIcon } from 'lucide-react';

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  run: () => void | Promise<void>;
  danger?: boolean;
  disabled?: boolean;
}

interface MenuState {
  x: number;
  y: number;
  items: MenuAction[];
  source: HTMLElement | null;
  field?: HTMLInputElement | HTMLTextAreaElement;
}

type OpenMenu = (event: MouseEvent, items: MenuAction[]) => void;

const MenuContext = createContext<OpenMenu>(() => {});

export function useActionMenu() {
  return useContext(MenuContext);
}

function fieldActions(field: HTMLInputElement | HTMLTextAreaElement): MenuAction[] {
  const selected = field.type !== 'password' && field.selectionStart !== field.selectionEnd;

  const command = (name: string) => () => {
    field.focus();
    document.execCommand(name);
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();

      if (field.isConnected && document.activeElement === field)
        document.execCommand('insertText', false, text);
    } catch {
      field.focus();
      document.execCommand('paste');
    }
  };

  return [
    {
      label: 'Undo',
      icon: Undo2,
      run: command('undo'),
      disabled: field.readOnly || !document.queryCommandEnabled('undo'),
    },
    {
      label: 'Redo',
      icon: Redo2,
      run: command('redo'),
      disabled: field.readOnly || !document.queryCommandEnabled('redo'),
    },
    { label: 'Cut', icon: Scissors, run: command('cut'), disabled: !selected || field.readOnly },
    { label: 'Copy', icon: Copy, run: command('copy'), disabled: !selected },
    { label: 'Paste', icon: Clipboard, run: paste, disabled: field.readOnly },
    { label: 'Select all', icon: TextSelect, run: () => field.select() },
  ];
}

function MenuPanel({ menu, close }: { menu: MenuState; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;

    if (!el) return undefined;

    const position = () => {
      el.style.left = Math.max(5, Math.min(menu.x, window.innerWidth - el.offsetWidth - 5)) + 'px';
      el.style.top = Math.max(5, Math.min(menu.y, window.innerHeight - el.offsetHeight - 5)) + 'px';
    };

    position();

    if (!menu.field)
      el.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });

    const outside = (e: Event) => {
      if (e.target instanceof Node && !el.contains(e.target)) close();
    };

    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
        menu.source?.focus({ preventScroll: true });

        return;
      }

      if (e.key === 'Tab') {
        close();

        return;
      }

      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('button:enabled'));
      const i = buttons.findIndex(button => button === document.activeElement);
      let next = i + (e.key === 'ArrowDown' ? 1 : -1);

      if (e.key === 'Home') next = 0;

      if (e.key === 'End' || (i < 0 && e.key === 'ArrowUp')) next = buttons.length - 1;
      buttons[(next + buttons.length) % buttons.length]?.focus();
    };

    const controller = new AbortController();
    const opts = { capture: true, signal: controller.signal };
    document.addEventListener('pointerdown', outside, opts);
    document.addEventListener('focusin', outside, opts);
    document.addEventListener('scroll', outside, opts);
    window.addEventListener('blur', close, { signal: controller.signal });
    window.addEventListener('resize', close, opts);
    window.addEventListener('keydown', key, opts);

    return () => controller.abort();
  }, [menu, close]);

  return createPortal(
    <div
      ref={ref}
      className="action-menu"
      role="menu"
      aria-label="Actions"
      onMouseDown={e => e.preventDefault()}
    >
      {menu.items.map(({ label, icon: Icon, run, disabled, danger }) => (
        <button
          key={label}
          type="button"
          role="menuitem"
          disabled={disabled}
          className={danger ? 'danger' : ''}
          onClick={() => {
            close();

            if (menu.field) menu.field.focus();

            return run();
          }}
        >
          <Icon size={14} />
          {label}
        </button>
      ))}
    </div>,
    menu.source?.closest('dialog:modal') ?? document.body,
  );
}

export function ActionMenus({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<MenuState | null>(null);

  useEffect(() => {
    const context = (e: globalThis.MouseEvent) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      const field = e.target;

      if (
        (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
        !field.disabled
      ) {
        field.focus();
        setMenu({ x: e.clientX, y: e.clientY, items: fieldActions(field), source: field, field });
      }
    };

    document.addEventListener('contextmenu', context);

    return () => document.removeEventListener('contextmenu', context);
  }, []);

  const open: OpenMenu = (e, items) => {
    e.preventDefault();
    e.stopPropagation();
    const source = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
    const rect = source?.getBoundingClientRect();
    const atButton = e.type === 'click' || (!e.clientX && !e.clientY);

    setMenu({
      x: atButton && rect ? rect.left : e.clientX,
      y: atButton && rect ? rect.bottom + 4 : e.clientY,
      source,
      items,
    });
  };

  return (
    <MenuContext.Provider value={open}>
      {children}
      {menu && <MenuPanel menu={menu} close={() => setMenu(null)} />}
    </MenuContext.Provider>
  );
}
