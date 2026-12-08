import { useContext } from "react";
import { SessionContext, type SessionContextValue } from "./sessionContext";

/** The signed-in member. Only valid inside a signed-in SessionProvider. */
export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (value === null) throw new Error("useSession must be used inside a signed-in SessionProvider");
  return value;
}
