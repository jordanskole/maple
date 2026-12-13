import type { RoomMember } from "@maple/schema";
import { createContext } from "react";

/**
 * The open room's members, for what depends on their read markers. Those move all the time, and as a prop they would
 * render every message again.
 */
export const MembersContext = createContext<readonly RoomMember[]>([]);
