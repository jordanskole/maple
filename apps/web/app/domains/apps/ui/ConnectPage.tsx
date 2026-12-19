import { Alert, Box, Button, Heading, List, Spinner, Stack, Text } from "@chakra-ui/react";
import { useAllowApp, useAppRequest } from "@maple/connected-apps";
import { ApiRequestError } from "@maple/identity";
import { PERMISSION_DESCRIPTIONS } from "@maple/schema";
import { useEffect, useRef } from "react";
import { useSession } from "~/domains/identity";
import ErrorAlert from "~/lib/ErrorAlert";
import { mayHaveWorked, readError } from "~/lib/readError";
import { authorizeUrl, errorUrl, readConnectRequest, type ConnectRequest } from "../hooks/connectRequest";

/**
 * Leaves for the app or for Cognito. `replace`, so this page isn't in the history: Back then goes to where the person
 * was before the app sent them here, not to a request that has been answered.
 */
const leave = (url: string) => window.location.replace(url);

/** The API's answer was no, so asking again gives the same one. */
const isRefusal = (error: Error | null) => error instanceof ApiRequestError && error.status < 500;

/** The catalog's words, or the scope itself: what is being allowed is never hidden. */
const describeScope = (scope: string) => Object.entries(PERMISSION_DESCRIPTIONS).find(([permission]) => permission === scope)?.[1] ?? scope;

/**
 * Asks the signed-in person whether an app may act for them. `search` is the address's query exactly as the app sent it.
 * `cognitoDomain` is null with the dev provider, where there is nowhere to go after Allow.
 */
export default function ConnectPage({ search, cognitoDomain }: { search: string; cognitoDomain: string | null }) {
  const request = readConnectRequest(search);
  return (
    <Box as="main" w="full" maxW="lg" mx="auto" px="4" py={{ base: "6", md: "16" }}>
      {request ? (
        <AppRequest request={request} cognitoDomain={cognitoDomain} />
      ) : (
        <ErrorAlert message="This link is incomplete." detail="Go back to the app and try connecting again." />
      )}
    </Box>
  );
}

/** Nothing here may lead to the app until the API has accepted its address: not a button, a link or a redirect. */
function AppRequest({ request, cognitoDomain }: { request: ConnectRequest; cognitoDomain: string | null }) {
  const { member } = useSession();
  const app = useAppRequest(request);
  const allow = useAllowApp();
  // Set at the first answer. The mutation's own state shows a moment later, after a second press could have landed.
  const answered = useRef(false);

  const unsupported = app.isSuccess && request.responseType !== "code" ? errorUrl(request, "unsupported_response_type") : null;
  useEffect(() => {
    if (unsupported !== null) leave(unsupported);
  }, [unsupported]);

  // The hook keeps the last answer after a failed check, so the error comes first.
  if (app.isError) {
    const { message } = readError(app.error);
    if (message === null) return null; // the session is over, and SessionProvider is replacing the screen
    return (
      <ErrorAlert message={message}>
        {!isRefusal(app.error) && (
          <Button size="xs" variant="outline" loading={app.isFetching} onClick={() => void app.refetch()}>
            Retry
          </Button>
        )}
      </ErrorAlert>
    );
  }
  if (!app.data || unsupported !== null) return <Spinner aria-label="Loading the app's request" />;

  const { id, name, scopes } = app.data;

  if (allow.isSuccess && cognitoDomain === null) {
    return (
      <Alert.Root status="info" role="status">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>You allowed {name}.</Alert.Title>
          <Alert.Description>There is no sign-in server here to send you back to it, so this is as far as it goes.</Alert.Description>
        </Alert.Content>
      </Alert.Root>
    );
  }

  function onAllow() {
    if (answered.current) return;
    answered.current = true;
    // These run only while this page still shows, so nobody is sent on after the session has changed. A check that fails
    // meanwhile doesn't stop them: the API checks the app again when it is allowed, so its yes is the newer answer.
    allow.mutate(
      { id },
      {
        onSuccess: () => {
          if (cognitoDomain !== null) leave(authorizeUrl(cognitoDomain, request));
        },
        onError: (error) => {
          answered.current = false;
          // Refused although it was just accepted: the app or the person has changed, so check before offering anything.
          if (isRefusal(error)) void app.refetch();
        },
      },
    );
  }

  function onCancel() {
    if (answered.current) return;
    answered.current = true;
    leave(errorUrl(request, "access_denied"));
  }

  const { message: allowError } = readError(allow.error);
  const busy = allow.isPending || allow.isSuccess;

  return (
    <Stack direction="column" gap="6" overflowWrap="anywhere">
      <Heading as="h1" size="xl">
        {name} wants to use maple as you, {member.displayName}
      </Heading>

      {scopes.length > 0 ? (
        <List.Root ps="5" gap="2">
          {scopes.map((scope) => (
            <List.Item key={scope}>{describeScope(scope)}</List.Item>
          ))}
        </List.Root>
      ) : (
        <Text>You don't have any of the permissions this app asks for, so there is nothing to allow.</Text>
      )}

      <Stack direction="column" gap="1" color="fg.muted">
        <Text>
          It will go to:{" "}
          <Text as="span" color="fg" fontWeight="medium">
            {new URL(request.redirectUri).host}
          </Text>
        </Text>
        {scopes.length > 0 && <Text>You can disconnect it at any time in Apps.</Text>}
      </Stack>

      {allowError && (
        <ErrorAlert
          message={allowError}
          detail={mayHaveWorked(allow.error) ? "It may have been allowed all the same. Try again, or check in Apps." : undefined}
        />
      )}

      <Stack direction="row" justify="flex-end" gap="3">
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        {scopes.length > 0 && (
          <Button loading={busy} disabled={app.isFetching} onClick={onAllow}>
            Allow
          </Button>
        )}
      </Stack>
    </Stack>
  );
}
