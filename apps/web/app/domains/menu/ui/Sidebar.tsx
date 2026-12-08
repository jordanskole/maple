import { Button, Stack } from "@chakra-ui/react";
import { Link } from "@tanstack/react-router";
import { LuMessageSquare, LuWorkflow } from "react-icons/lu";
import { useSession } from "~/domains/identity";

export default function Sidebar() {
  const { can } = useSession();

  return (
    <Stack as="nav" direction="column" gap="1" p="2" w="52" h="full" borderRightWidth="1px">
      <Button asChild variant="ghost" justifyContent="flex-start">
        <Link to="/chat">
          <LuMessageSquare />
          Chat
        </Link>
      </Button>
      {can("read:automation@household") && (
        <Button asChild variant="ghost" justifyContent="flex-start">
          <Link to="/automations">
            <LuWorkflow />
            Automations
          </Link>
        </Button>
      )}
    </Stack>
  );
}
