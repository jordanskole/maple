import { useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject, type UIEvent } from "react";

/** Nearer to the bottom than this is at the bottom, and to the top, at the top. */
const NEAR = 40;

/**
 * A list that stays at its bottom while someone is there, and otherwise keeps what they are reading where it is,
 * whatever is added above or below it. Browsers differ in how much of this they do, so their own is turned off
 * (`overflowAnchor: "none"` on the scroller).
 *
 * `sending` holds the ids of my messages on their way. Each new one goes to the bottom.
 */
export function useStickyScroll({ sending, onTop }: { sending: readonly string[]; onTop?: () => void }): {
  scroller: RefObject<HTMLDivElement | null>;
  /** Holds one child for each item. */
  list: RefObject<HTMLDivElement | null>;
  onScroll: (event: UIEvent<HTMLDivElement>) => void;
  isAtBottom: () => boolean;
} {
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastTop = useRef(0);
  /**
   * The first item in view and all after it, and where each was. The first one still there keeps the place: the "New"
   * line, and the rows of threads that are now loaded, go when older messages come. That can be all that was in view.
   */
  const reading = useRef<{ item: Element; top: number }[]>([]);
  const jumpedFor = useRef(new Set<string>());

  function remember(box: HTMLDivElement) {
    lastTop.current = box.scrollTop;
    reading.current = [];
    if (atBottom.current) return;
    const edge = box.getBoundingClientRect().top;
    for (const item of list.current?.children ?? []) {
      const { top, bottom } = item.getBoundingClientRect();
      if (bottom <= edge) continue;
      reading.current.push({ item, top: top - edge });
    }
  }

  function settle() {
    const box = scroller.current;
    if (!box) return;
    if (atBottom.current) box.scrollTop = box.scrollHeight;
    else {
      const kept = reading.current.find(({ item }) => item.isConnected);
      const moved = kept ? kept.item.getBoundingClientRect().top - box.getBoundingClientRect().top - kept.top : 0;
      if (moved !== 0) box.scrollTop += moved;
    }
    remember(box);
  }

  useLayoutEffect(() => {
    for (const id of sending) {
      if (jumpedFor.current.has(id)) continue;
      jumpedFor.current.add(id);
      atBottom.current = true;
    }
  });
  // After every render, before it is painted.
  useLayoutEffect(settle);

  // And for what changes size without this rendering: a phone's keyboard, or something opened inside a message.
  const onResize = useEffectEvent(settle);
  useEffect(() => {
    const observer = new ResizeObserver(() => onResize());
    if (scroller.current) observer.observe(scroller.current);
    if (list.current) observer.observe(list.current);
    return () => observer.disconnect();
  }, []);

  return {
    scroller,
    list,
    onScroll({ currentTarget: box }) {
      const wentUp = box.scrollTop < lastTop.current;
      atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR;
      remember(box);
      if (wentUp && box.scrollTop <= NEAR) onTop?.();
    },
    isAtBottom: () => atBottom.current,
  };
}
