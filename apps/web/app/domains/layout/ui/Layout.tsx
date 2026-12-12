import { Box, Flex, Heading, IconButton, Stack } from "@chakra-ui/react";
import { useState } from "react";
import { IconMenu2 } from "@tabler/icons-react";
import { SignedInAs } from "~/domains/identity";
import { Sidebar } from "~/domains/menu";
import { ColorModeButton } from "~/lib/colorMode";

export default function Layout({ children }: { children: React.ReactNode }) {
  // Closed at first on a phone, where it would take half the screen. Only rendered once signed in, so in the browser.
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia("(min-width: 48rem)").matches);

  return (
    <Stack direction="column" w="100dvw" h="100dvh" gap="0">
      <Flex direction="row" align="center" px="2" py="1" gap="2" flexShrink="0" borderBottomWidth="1px">
        <IconButton
          aria-label="Toggle menu"
          variant="ghost"
          size="sm"
          onClick={() => setSidebarOpen((open) => !open)}
        >
          <IconMenu2 />
        </IconButton>
        <Heading size="md" flex="1">
          Maple
        </Heading>
        <ColorModeButton />
        <SignedInAs />
      </Flex>

      <Flex direction="row" flex="1" minH="0">
        {sidebarOpen && <Sidebar />}
        <Box flex="1" minW="0" h="full" overflow="auto">
          {children}
        </Box>
      </Flex>
    </Stack>
  );
}
