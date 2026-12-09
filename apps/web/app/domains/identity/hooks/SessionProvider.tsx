import { Center, Spinner } from "@chakra-ui/react";
import type { IdentityProvider, SignInChoice } from "@maple/identity";
import { hasPermission, type Session } from "@maple/schema";
import { useCallback, useEffect, useMemo, useState } from "react";
import SignInButton from "../ui/SignInButton";
import SignInPicker from "../ui/SignInPicker";
import { SessionContext, type SessionContextValue } from "./sessionContext";

type State =
  | { status: "loading" }
  | { status: "ready"; provider: IdentityProvider; session: Session | null; members: SignInChoice[] };

/**
 * `createProvider` runs in the browser only (after mount), because the SPA
 * shell is pre-rendered at build time where `window` does not exist.
 */
export default function SessionProvider({
  createProvider,
  children,
}: {
  createProvider: () => IdentityProvider;
  children: React.ReactNode;
}) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    const provider = createProvider();
    Promise.all([provider.getSession(), provider.listSignInChoices()]).then(([session, members]) => {
      if (!cancelled) setState({ status: "ready", provider, session, members });
    });
    return () => {
      cancelled = true;
    };
  }, [createProvider]);

  const signIn = useCallback(async (memberId: string) => {
    if (state.status !== "ready") return;
    const session = await state.provider.signIn({ memberId });
    setState((previous) => (previous.status === "ready" ? { ...previous, session } : previous));
  }, [state]);

  const signOut = useCallback(async () => {
    if (state.status !== "ready") return;
    await state.provider.signOut();
    setState((previous) => (previous.status === "ready" ? { ...previous, session: null } : previous));
  }, [state]);

  const value = useMemo<SessionContextValue | null>(() => {
    if (state.status !== "ready" || state.session === null) return null;
    const session = state.session;
    const member = state.members.find((choice) => choice.memberId === session.memberId);
    if (!member) return null;
    return {
      session,
      member,
      members: state.members,
      can: (permission) => hasPermission(session.permissions, permission),
      signOut,
      switchTo: signIn,
    };
  }, [state, signIn, signOut]);

  if (state.status === "loading") {
    return (
      <Center h="100dvh">
        <Spinner />
      </Center>
    );
  }

  if (value === null) {
    // A provider with choices (the dev stand-in) shows the picker; a redirect provider shows a button.
    // A session whose member is not among the choices also lands here, never on a blank screen.
    if (state.members.length === 0 || state.session !== null) {
      return <SignInButton onSignIn={() => void state.provider.signIn()} />;
    }
    return <SignInPicker choices={state.members} onChoose={signIn} />;
  }

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
