import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { SessionProvider } from "~/domains/identity";
import { ColorModeProvider } from "~/lib/colorMode";
import { getIdentityProvider } from "~/lib/identity";
import ToasterHost from "~/lib/ToasterHost";

const queryClient = new QueryClient();

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Maple" },
    ],
  }),
  shellComponent: RootDocument,
  component: RootComponent,
});

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  return (
    <ChakraProvider value={defaultSystem}>
      <ColorModeProvider>
        <QueryClientProvider client={queryClient}>
          <SessionProvider createProvider={getIdentityProvider}>
            <Outlet />
          </SessionProvider>
          <ToasterHost />
        </QueryClientProvider>
      </ColorModeProvider>
    </ChakraProvider>
  );
}
