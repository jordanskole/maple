import type { RoomMember } from "@maple/schema";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { RoomView } from "../store/chatStore";
import { useChat, useChatStore } from "./useChat";

/** A marker that couldn't be moved is tried again after this long, or with the next event. */
const RETRY_MS = 30_000;

/**
 * Moves my marker to a room's newest message while I am reading it: the tab is visible and `isInView`. Asks once for
 * each. Returns a function to call when `isInView` may have changed.
 *
 * `onSeenLive` is told of the messages that came while I was reading, which are never new to me.
 */
export function useReadMarker(
  room: Pick<RoomView, "id" | "messages" | "from">,
  me: RoomMember | undefined,
  isInView: () => boolean,
  onSeenLive: (ids: string[]) => void,
): () => void {
  const { id: roomId, messages } = room;
  const store = useChatStore();
  const newest = messages.at(-1);
  const asked = useRef<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const { caughtUp } = useChat();
  const held = useRef<{ room: typeof room; caughtUp: boolean } | null>(null);
  const isReading = () => document.visibilityState === "visible" && isInView();

  function check() {
    if (!isReading() || !newest || !me || newest.id === asked.current) return;
    if (me.lastReadAt !== null && Date.parse(me.lastReadAt) >= Date.parse(newest.sentAt)) return;
    asked.current = newest.id;
    // Nobody asked for this, so nobody is told that it failed.
    store.markRead(roomId, newest.id).catch(() => setFailed(newest.id));
  }

  // Before it is painted, so that nothing is called new for a moment.
  useLayoutEffect(() => {
    const before = held.current;
    held.current = { room, caughtUp };
    // What comes before the store has caught up was waiting for me.
    if (!before?.caughtUp || before.room.messages === messages || !isReading()) return;
    const known = new Set(before.room.messages.map(({ id }) => id));
    // From before the loaded history it is an older page. Both times are the server's: this device's clock may be wrong.
    const live = messages.filter(({ id, sentAt }) => !known.has(id) && Date.parse(sentAt) >= Date.parse(before.room.from));
    if (live.length > 0) onSeenLive(live.map(({ id }) => id));
  });

  const onChange = useEffectEvent(check);
  useEffect(() => {
    onChange();
  });
  useEffect(() => {
    const onVisible = () => onChange();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  useEffect(() => {
    if (failed === null) return;
    const timer = setTimeout(() => {
      if (asked.current === failed) asked.current = null;
      setFailed(null);
    }, RETRY_MS);
    return () => clearTimeout(timer);
  }, [failed]);

  return check;
}
