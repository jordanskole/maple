import type { SignInChoice } from "@maple/identity";
import type { Session } from "@maple/schema";
import { createContext } from "react";

export type SessionContextValue = {
  session: Session;
  member: SignInChoice;
  members: SignInChoice[];
  can: (permission: string) => boolean;
  signOut: () => Promise<void>;
  switchTo: (memberId: string) => Promise<void>;
};

export const SessionContext = createContext<SessionContextValue | null>(null);
