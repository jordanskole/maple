import { Center, Spinner, Text } from "@chakra-ui/react";
import { hasPermission } from "@maple/schema";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import ApiUnavailable from "../ui/ApiUnavailable";
import SignInButton from "../ui/SignInButton";
import SignInPicker from "../ui/SignInPicker";
import { SessionContext, type SessionContextValue } from "./sessionContext";
import { createSessionStore, type SessionBackend } from "./sessionStore";

/**
 * `connect` runs in the browser only (after mount), because the SPA
 * shell is pre-rendered at build time where `window` does not exist.
 */
export default function SessionProvider({
  connect,
  children,
}: {
  connect: () => SessionBackend;
  children: React.ReactNode;
}) {
  const queryClient = useQueryClient();
  const store = useMemo(
    () => createSessionStore({ connect, clearCache: () => queryClient.clear() }),
    [connect, queryClient],
  );
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);

  useEffect(() => {
    void store.start();
    return store.stop;
  }, [store]);

  const value = useMemo<SessionContextValue | null>(() => {
    if (state.status !== "signed-in") return null;
    const { session, members } = state;
    return {
      session,
      member: { memberId: session.memberId, displayName: session.displayName },
      members,
      can: (permission) => hasPermission(session.permissions, permission),
      signOut: store.signOut,
      switchTo: store.signIn,
    };
  }, [state, store]);

  if (value !== null) return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;

  if (state.status === "failed") {
    return (
      <Center h="100dvh" p="6">
        <Text color="fg.error">Sign-in is not available: {state.message}</Text>
      </Center>
    );
  }

  if (state.status === "unavailable") {
    return <ApiUnavailable message={state.message} onRetry={() => void store.retry()} />;
  }

  if (state.status === "signed-out") {
    // A provider with choices (the dev stand-in) shows the picker; a redirect provider shows a button.
    if (state.choices.length === 0) return <SignInButton onSignIn={() => void store.signIn()} />;
    return <SignInPicker choices={state.choices} onChoose={store.signIn} />;
  }

  return (
    <Center h="100dvh">
      <Spinner />
    </Center>
  );
}
