import { useState } from "react";

/** How many items a list starts with, and how many more each press shows. */
const STEP = 200;

/**
 * Which part of a long list is rendered: its newest 200 items, until someone scrolls up. From then on nothing that is
 * shown goes, whatever arrives, and `showMore` adds 200 above. Back at the bottom it is the newest 200 again, and it is
 * never fewer than that: rows of old threads can all go at once, when their first messages load.
 *
 * `ids` are oldest first, and sort by time. What is shown starts at `start`.
 */
export function useShownItems(ids: readonly string[]): {
  start: number;
  /** Shows 200 more, also of ones that are still to come when there are none now. */
  showMore: () => void;
  /** Call it whenever the list is scrolled. */
  onScrolled: (atBottom: boolean) => void;
} {
  /** An item, and how many to show above it. Null at the bottom. By id, because items come above it and may go. */
  const [held, setHeld] = useState<{ first: string; above: number } | null>(null);

  const newest = Math.max(0, ids.length - STEP);
  let start = newest;
  if (held) {
    const index = ids.findIndex((id) => id >= held.first);
    start = Math.max(0, (index < 0 ? ids.length : index) - held.above);
  }
  const isShort = start > newest;
  if (isShort) start = newest;
  const first = ids[start];
  // Held from here on, so that what arrives next doesn't push any of it out.
  if (isShort && first !== undefined) setHeld({ first, above: 0 });

  return {
    start,
    showMore() {
      if (first !== undefined) setHeld({ first, above: STEP });
    },
    onScrolled(atBottom) {
      if (atBottom) setHeld(null);
      // Not over what `showMore` has just asked for, in the same event.
      else if (first !== undefined) setHeld((now) => now ?? { first, above: 0 });
    },
  };
}
