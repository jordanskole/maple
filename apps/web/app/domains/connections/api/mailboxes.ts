import {
  ListMailboxesResponseSchema,
  MailboxResponseSchema,
  StartGmailConnectResponseSchema,
  type FinishGmailConnectRequest,
  type Mailbox,
} from "@maple/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApiClient } from "~/lib/api";

export const MAILBOXES_KEY = ["mailboxes"] as const;

/** The caller's own mailboxes, disconnected ones included. `isFailed` is true when the list could not be read and none is known. */
export function useMailboxes(): { mailboxes: Mailbox[]; gmailAvailable: boolean; isPending: boolean; isFailed: boolean; refetch: () => void } {
  const query = useQuery({
    queryKey: MAILBOXES_KEY,
    queryFn: () => getApiClient().request("GET", "/v1/mailboxes", { schema: ListMailboxesResponseSchema }),
  });
  return {
    mailboxes: query.data?.mailboxes ?? [],
    gmailAvailable: query.data?.gmailAvailable ?? false,
    isPending: query.isPending,
    isFailed: query.isError && !query.data,
    refetch: () => void query.refetch(),
  };
}

/** Asks for Google's address to send the person to. */
export function useStartGmail() {
  return useMutation({
    mutationFn: (origin: string) =>
      getApiClient().request("POST", "/v1/mailboxes/gmail/start", { body: { origin }, schema: StartGmailConnectResponseSchema }),
  });
}

/** Hands Google's answer to the API. The list is read again afterwards. */
export function useFinishGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: FinishGmailConnectRequest) =>
      getApiClient().request("POST", "/v1/mailboxes/gmail/finish", { body: input, schema: MailboxResponseSchema }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: MAILBOXES_KEY }),
  });
}

/** Disconnects a mailbox. It leaves the list only when the server has answered and the list is read again. */
export function useDisconnectMailbox() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => getApiClient().request("DELETE", `/v1/mailboxes/${encodeURIComponent(id)}`, { schema: MailboxResponseSchema }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: MAILBOXES_KEY }),
  });
}
