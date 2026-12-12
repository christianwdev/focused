import { useEffect, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useFocused } from '../context/FocusedContext';

interface Point {
  clientX: number;
  clientY: number;
}

function edgeSpeed(distance: number) {
  return Math.max(0, Math.min(1, (44 - distance) / 44)) * 14;
}

// Include the space below short columns. The New list form isn't a drop target.
function destination(board: HTMLElement, source: HTMLElement, point: Point, scroll: boolean) {
  const { clientX: x, clientY: y } = point;
  const bounds = board.getBoundingClientRect();

  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;

  if (scroll) board.scrollLeft += edgeSpeed(bounds.right - x) - edgeSpeed(x - bounds.left);

  const column = Array.from(board.querySelectorAll<HTMLElement>('[data-column]')).find(el => {
    const rect = el.getBoundingClientRect();

    return x >= rect.left - 9 && x <= rect.right + 9;
  });

  const list = column?.querySelector<HTMLElement>('.board-cards');

  if (!column || !list) return null;

  if (scroll) {
    const rect = list.getBoundingClientRect();
    list.scrollTop += edgeSpeed(rect.bottom - y) - edgeSpeed(y - rect.top);
  }

  // Completed and starred groups keep their meaning when a card moves.
  const rank = Number(source.dataset.rank);

  const others = Array.from(list.querySelectorAll<HTMLElement>('[data-card]')).filter(
    el => el !== source,
  );

  const next = others.find(el => {
    const other = Number(el.dataset.rank);

    if (rank !== other) return rank < other;
    const rect = el.getBoundingClientRect();

    return y < rect.top + rect.height / 2;
  });

  return { column, next, last: others.at(-1) };
}

function lift(card: HTMLElement, bounds: DOMRect) {
  const preview = card.cloneNode(true);

  if (!(preview instanceof HTMLElement)) throw new Error('Expected a card');
  preview.classList.add('board-lift');
  preview.inert = true;
  preview.style.width = bounds.width + 'px';
  const style = getComputedStyle(card);

  for (const key of ['--accent', '--tint', '--line'])
    preview.style.setProperty(key, style.getPropertyValue(key));
  document.body.append(preview);
  card.dataset.lifted = 'true';

  return preview;
}

type Target = ReturnType<typeof destination>;

function mark(target: Target, active: boolean) {
  if (!target) return;
  target.column.toggleAttribute('data-over', active);
  target.next?.toggleAttribute('data-insert-before', active);

  if (!target.next) target.last?.toggleAttribute('data-insert-after', active);
}

export function useBoardDrag() {
  const { actions } = useFocused();
  const cancel = useRef<(() => void) | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => () => cancel.current?.(), []);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary || !(event.target instanceof Element)) return;
    suppressClick.current = false;
    const origin = event.target;
    const card = origin.closest<HTMLElement>('[data-card]');
    const task = card?.dataset.card;

    if (
      !card ||
      !task ||
      origin.closest(
        'button:not(.board-name,.board-snippet),input,select,label,.floating-tag-dropdown',
      )
    )
      return;

    if (event.pointerType === 'touch' && !origin.closest('.board-grip')) return;

    const board = event.currentTarget;
    const { pointerId, clientX, clientY } = event;
    const rect = card.getBoundingClientRect();
    const controller = new AbortController();
    const { signal } = controller;
    let preview: HTMLElement | null = null;
    let target: Target = null;
    let frame = 0;
    let point: Point = event;

    const paint = () => {
      if (!preview) return;

      if (!card.isConnected) {
        finish();

        return;
      }

      preview.style.transform =
        'translate3d(' +
        (point.clientX - clientX + rect.left) +
        'px,' +
        (point.clientY - clientY + rect.top) +
        'px,0)';

      const next = destination(board, card, point, true);

      if (
        target?.column !== next?.column ||
        target?.next !== next?.next ||
        target?.last !== next?.last
      ) {
        mark(target, false);
        mark(next, true);
        target = next;
      }

      frame = requestAnimationFrame(paint);
    };

    const finish = () => {
      controller.abort();
      cancelAnimationFrame(frame);
      mark(target, false);
      preview?.remove();
      delete card.dataset.lifted;

      if (origin.hasPointerCapture(pointerId)) origin.releasePointerCapture(pointerId);
      cancel.current = null;
    };

    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      point = e;

      if (preview || Math.hypot(e.clientX - clientX, e.clientY - clientY) < 5) return;
      suppressClick.current = true;
      preview = lift(card, rect);
      paint();
    };

    cancel.current?.();
    cancel.current = finish;
    origin.setPointerCapture(pointerId);
    window.addEventListener('pointermove', move, { signal });

    window.addEventListener(
      'pointerup',
      e => {
        if (e.pointerId !== pointerId) return;
        const drop = preview && destination(board, card, e, false);
        finish();

        if (drop)
          actions
            .editProject({
              op: 'place',
              task,
              tag: drop.column.dataset.column ?? '',
              before: drop.next?.dataset.card ?? null,
            })
            .catch(console.error);
      },
      { signal },
    );

    window.addEventListener(
      'pointercancel',
      e => {
        if (e.pointerId === pointerId) finish();
      },
      { signal },
    );

    origin.addEventListener('lostpointercapture', finish, { signal });
    window.addEventListener('blur', finish, { signal });

    window.addEventListener(
      'keydown',
      e => {
        if (e.key === 'Escape') {
          e.preventDefault();
          finish();
        }
      },
      { capture: true, signal },
    );
  };

  const onClickCapture = (e: ReactMouseEvent) => {
    if (suppressClick.current && e.detail > 0) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick.current = false;
    }
  };

  return { onPointerDown, onClickCapture };
}
