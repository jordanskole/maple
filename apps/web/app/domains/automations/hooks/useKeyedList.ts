import { moved } from "@maple/automations";
import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Keys for a list whose items have no ids, so each keeps its own inputs when others move. Change them with the list.
 * `focusNext` moves the focus to what a selector finds inside `root`, once the change is on the screen.
 */
export function useKeyedList(length: number, root: RefObject<HTMLElement | null>) {
  const [{ keys, next }, setKeys] = useState(() => ({ keys: Array.from({ length }, (_, i) => i), next: length }));
  const selector = useRef<string | null>(null);

  // After every render, because it is the change of the list, not of these keys, that puts the target on the screen.
  useEffect(() => {
    if (selector.current === null) return;
    root.current?.querySelector<HTMLElement>(selector.current)?.focus();
    selector.current = null;
  });

  return {
    keys,
    /** The key the next added item will have. */
    next,
    add: () => setKeys({ keys: [...keys, next], next: next + 1 }),
    remove: (index: number) => setKeys({ keys: keys.filter((_, i) => i !== index), next }),
    move: (from: number, to: number) => setKeys({ keys: moved(keys, from, to), next }),
    focusNext: (target: string) => {
      selector.current = target;
    },
  };
}
