import { Button, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import type { AutomationRun } from "@maple/schema";
import type { UseQueryResult } from "@tanstack/react-query";
import ErrorAlert from "~/lib/ErrorAlert";
import { readError } from "~/lib/readError";
import RunItem from "./RunItem";

/** The automation's log, newest run first. */
export default function RunList({ runs, timeZone }: { runs: UseQueryResult<AutomationRun[]>; timeZone?: string }) {
  const { message } = readError(runs.error);
  return (
    <Stack direction="column" gap="3">
      <Heading as="h2" size="md">
        Runs
      </Heading>
      {message && (
        <ErrorAlert message={message}>
          <Button size="xs" variant="outline" loading={runs.isFetching} onClick={() => void runs.refetch()}>
            Retry
          </Button>
        </ErrorAlert>
      )}
      {!runs.data && !message && <Spinner aria-label="Loading runs" />}
      {runs.data?.length === 0 && <Text color="fg.muted">No runs yet</Text>}
      {runs.data && runs.data.length > 0 && (
        <Stack as="ul" listStyleType="none" direction="column" gap="0" borderTopWidth="1px">
          {runs.data.map((run, index) => (
            <RunItem key={run.id} run={run} timeZone={timeZone} defaultOpen={index === 0} />
          ))}
        </Stack>
      )}
    </Stack>
  );
}
