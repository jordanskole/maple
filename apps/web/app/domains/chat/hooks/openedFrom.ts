declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The page of chat that this entry was opened from, so the one before it in the history. */
    openedFrom?: OpenedFrom;
    /** The id of the link that opened this thread. */
    threadLink?: string;
  }
}

export type OpenedFrom = "rooms" | "room";
