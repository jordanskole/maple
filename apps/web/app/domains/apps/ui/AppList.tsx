import { Button, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useId, type ReactNode } from "react";
import ErrorAlert from "~/lib/ErrorAlert";
import { readError } from "~/lib/readError";

/** One titled list of apps: loading, failed (with Retry), empty or shown. A failed refresh keeps what it had. */
export default function AppList<App>({
  title,
  query,
  emptyText,
  renderApp,
}: {
  title: string;
  query: UseQueryResult<{ apps: App[] }>;
  emptyText: string;
  renderApp: (app: App) => ReactNode;
}) {
  const titleId = useId();
  const { message } = readError(query.error);
  const apps = query.data?.apps;

  return (
    <Stack as="section" aria-labelledby={titleId} direction="column" gap="3">
      <Heading as="h2" size="md" id={titleId}>
        {title}
      </Heading>
      {message && (
        <ErrorAlert message={message}>
          <Button size="xs" variant="outline" loading={query.isFetching} onClick={() => void query.refetch()}>
            Retry
          </Button>
        </ErrorAlert>
      )}
      {!apps && !message && <Spinner aria-label="Loading apps" />}
      {apps?.length === 0 && <Text color="fg.muted">{emptyText}</Text>}
      {apps && apps.length > 0 && (
        <Stack as="ul" listStyleType="none" direction="column" gap="0" borderTopWidth="1px">
          {apps.map(renderApp)}
        </Stack>
      )}
    </Stack>
  );
}
