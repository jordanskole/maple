import { Navigate, useLocation, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

/**
 * Leaves the address of a room that is gone, as BackLink would: back in the history if chat opened it, or else the list
 * in its place. From a thread that leads to the room's own entry, which is then left in the same way.
 */
export default function LeaveRoom() {
  const router = useRouter();
  const isOpenedHere = useLocation({ select: ({ state }) => state.openedFrom !== undefined });
  // Strict mode runs the effect twice, and that would go back twice.
  const isLeaving = useRef(false);

  useEffect(() => {
    if (!isOpenedHere || isLeaving.current) return;
    isLeaving.current = true;
    router.history.back();
  }, [isOpenedHere, router]);

  return isOpenedHere ? null : <Navigate to="/chat" replace />;
}
