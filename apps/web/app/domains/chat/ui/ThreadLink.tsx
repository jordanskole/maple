import { Link, useSearch, type LinkComponentProps } from "@tanstack/react-router";

/** Opens a thread. From another thread it takes that one's place, so that closing it leads to the room. */
export default function ThreadLink({
  id,
  roomId,
  threadId,
  ...props
}: { id: string; roomId: string; threadId: string } & Omit<LinkComponentProps<"a">, "id" | "to" | "params" | "search" | "state" | "replace">) {
  const isInThread = useSearch({ strict: false, select: ({ thread }) => thread !== undefined });

  return (
    <Link
      {...props}
      id={id}
      to="/chat/$roomId"
      params={{ roomId }}
      search={{ thread: threadId }}
      replace={isInThread}
      state={(before) => ({ ...before, openedFrom: isInThread ? before.openedFrom : "room", threadLink: id })}
    />
  );
}
