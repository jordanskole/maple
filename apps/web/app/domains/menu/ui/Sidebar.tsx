import { Badge, Button, Stack, VisuallyHidden } from "@chakra-ui/react";
import { PERMISSIONS } from "@maple/schema";
import { Link } from "@tanstack/react-router";
import { IconApps, IconCalendar, IconPlugConnected, IconMessage, IconTopologyStar3, IconUsers } from "@tabler/icons-react";
import { useUnread } from "~/domains/chat";
import { useMailboxes } from "~/domains/connections";
import { useSession } from "~/domains/identity";

/** `onNavigate` runs when a link is chosen. */
export default function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { can } = useSession();
  const unread = useUnread();
  const { mailboxes } = useMailboxes();
  const showConnections = can(PERMISSIONS.READ_MAIL_SELF) || mailboxes.some((mailbox) => mailbox.status !== "disconnected");

  return (
    <Stack as="nav" direction="column" gap="1" p="2" w="52" h="full" borderRightWidth="1px">
      <Button asChild variant="ghost" justifyContent="flex-start">
        <Link to="/chat" onClick={onNavigate}>
          <IconMessage />
          Chat
          {unread > 0 && (
            <Badge ms="auto" colorPalette="blue" variant="solid" rounded="full">
              {unread}
              <VisuallyHidden> unread</VisuallyHidden>
            </Badge>
          )}
        </Link>
      </Button>
      {can(PERMISSIONS.READ_CALENDAR_HOUSEHOLD) && (
        <Button asChild variant="ghost" justifyContent="flex-start">
          <Link to="/calendar" onClick={onNavigate}>
            <IconCalendar />
            Calendar
          </Link>
        </Button>
      )}
      {can("read:automation@household") && (
        <Button asChild variant="ghost" justifyContent="flex-start">
          <Link to="/automations" onClick={onNavigate}>
            <IconTopologyStar3 />
            Automations
          </Link>
        </Button>
      )}
      {can(PERMISSIONS.READ_MEMBER_HOUSEHOLD) && (
        <Button asChild variant="ghost" justifyContent="flex-start">
          <Link to="/team" onClick={onNavigate}>
            <IconUsers />
            Team
          </Link>
        </Button>
      )}
      {showConnections && (
        <Button asChild variant="ghost" justifyContent="flex-start">
          <Link to="/connections" onClick={onNavigate}>
            <IconPlugConnected />
            Connections
          </Link>
        </Button>
      )}
      <Button asChild variant="ghost" justifyContent="flex-start">
        <Link to="/apps" onClick={onNavigate}>
          <IconApps />
          Apps
        </Link>
      </Button>
    </Stack>
  );
}
