import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { scrollBehavior } from './lib/browser.ts';
import type { PrintedReceipt } from './lib/run.ts';

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const MARGIN = 12;

export interface ReceiptScroll {
  section: RefObject<HTMLElement | null>;
  pane: RefObject<HTMLDivElement | null>;
  /** Keep the last printed line in view until the visitor scrolls by hand. */
  follow: () => void;
}

/**
 * On wide screens the receipt scrolls inside its own pane, so that it stays in view next to the timeline.
 * On a phone it is a part of the page and the page itself scrolls.
 */
export function useReceiptScroll(printed: PrintedReceipt | null): ReceiptScroll {
  const section = useRef<HTMLElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(false);
  const onPaper = printed?.onPaper ?? 0;
  const isComplete = printed?.complete ?? false;

  useEffect(() => {
    const stop = () => {
      isFollowing.current = false;
    };
    const stopByKey = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) stop();
    };
    addEventListener('wheel', stop, { passive: true });
    addEventListener('touchmove', stop, { passive: true });
    addEventListener('keydown', stopByKey);
    return () => {
      removeEventListener('wheel', stop);
      removeEventListener('touchmove', stop);
      removeEventListener('keydown', stopByKey);
    };
  }, []);

  useLayoutEffect(() => {
    const resize = () => pane.current && fitIntoWindow(pane.current);
    resize();
    addEventListener('scroll', resize, { passive: true });
    addEventListener('resize', resize);
    return () => {
      removeEventListener('scroll', resize);
      removeEventListener('resize', resize);
    };
  }, []);

  useEffect(() => {
    if (!isFollowing.current || !section.current || !pane.current || onPaper === 0) return;
    if (isPane(pane.current)) followInPane(pane.current);
    else followInPage(section.current, pane.current);
    if (isComplete) isFollowing.current = false;
  }, [onPaper, isComplete]);

  const follow = useCallback(() => {
    isFollowing.current = true;
    section.current?.focus({ preventScroll: true });
  }, []);

  return { section, pane, follow };
}

const isPane = (pane: HTMLElement) => getComputedStyle(pane).overflowY === 'auto';

/** The pane ends where the window ends, wherever the page is scrolled to. */
function fitIntoWindow(pane: HTMLElement): void {
  const topWhenStuck = pane.offsetTop;
  const top = Math.max(pane.getBoundingClientRect().top, topWhenStuck);
  pane.style.maxHeight = isPane(pane) ? `${Math.max(innerHeight - top - MARGIN, 240)}px` : '';
}

/** The result starts at the top of the view: a person reads it from the beginning. */
const resultOf = (pane: HTMLElement) => pane.querySelector('[data-result]');

function followInPane(pane: HTMLElement): void {
  const result = resultOf(pane);
  const top = result
    ? pane.scrollTop + result.getBoundingClientRect().top - pane.getBoundingClientRect().top - MARGIN
    : pane.scrollHeight;
  pane.scrollTo({ top, behavior: scrollBehavior() });
}

function followInPage(section: HTMLElement, pane: HTMLElement): void {
  const start = scrollY + section.getBoundingClientRect().top;
  const barHeight = pane.getBoundingClientRect().top - section.getBoundingClientRect().top;
  const result = resultOf(pane);
  const top = result
    ? scrollY + result.getBoundingClientRect().top - barHeight
    : Math.max(start, scrollY + pane.getBoundingClientRect().bottom - innerHeight + 4 * MARGIN);
  scrollTo({ top, behavior: scrollBehavior() });
}
