import { Button, Stack } from "@chakra-ui/react";
import { PERMISSIONS } from "@maple/schema";
import { Link } from "@tanstack/react-router";
import { IconMessage, IconTopologyStar3, IconUsers } from "@tabler/icons-react";
import { useSession } from "~/domains/identity";

export default function Sidebar() {
  const { can } = useSession();

  return (
    <Stack as="nav" direction="column" gap="1" p="2" w="52" h="full" borderRightWidth="1px">
      <Button asChild variant="ghost" justifyContent="flex-start">
        <Link to="/chat">
          <IconMessage />
          Chat
        </Link>
      </Button>
      {can("read:automation@household") && (
        <Button asChild variant="ghost" justifyContent="flex-start">
          <Link to="/automations">
            <IconTopologyStar3 />
            Automations
          </Link>
        </Button>
      )}
      {can(PERMISSIONS.READ_MEMBER_HOUSEHOLD) && (
        <Button asChild variant="ghost" justifyContent="flex-start">
          <Link to="/team">
            <IconUsers />
            Team
          </Link>
        </Button>
      )}
    </Stack>
  );
}
