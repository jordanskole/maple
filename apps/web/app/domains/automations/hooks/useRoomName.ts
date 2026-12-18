import { useCallback } from "react";
import { useRooms } from "~/domains/chat";

/** Gives a chat room's name; undefined for one the person can't read, or while the rooms load. */
export function useRoomName(): (id: string) => string | undefined {
  const { rooms } = useRooms();
  return useCallback((id: string) => rooms.find((room) => room.id === id)?.name, [rooms]);
}
