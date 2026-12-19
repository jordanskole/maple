import { Text } from "@chakra-ui/react";
import { useRemoveApp } from "@maple/connected-apps";
import type { RegisteredApp } from "@maple/schema";
import { useRef } from "react";
import FormDialog from "~/lib/FormDialog";
import { mayHaveWorked, readError } from "~/lib/readError";
import { appsHeading } from "../hooks/appsHeading";

/**
 * Removes an app for everyone. `app` is what it was when the dialog opened: a removal can cut the app off and still
 * fail, and then it is gone from the list while this offers Retry, which the API accepts for a removed app.
 */
export default function RemoveAppDialog({ app, onClose }: { app: RegisteredApp; onClose: () => void }) {
  const remove = useRemoveApp();
  // The Remove button that opened this is gone, or is about to be.
  const mayBeGone = useRef(false);

  function submit() {
    remove.mutate(
      { id: app.id },
      {
        onSuccess: () => {
          mayBeGone.current = true;
          onClose();
        },
        onError: (error) => {
          if (mayHaveWorked(error)) mayBeGone.current = true;
        },
      },
    );
  }

  return (
    <FormDialog
      title={`Remove ${app.name}?`}
      message={readError(remove.error).message}
      submitLabel={remove.isError ? "Retry" : "Remove"}
      destructive
      pending={remove.isPending}
      onSubmit={submit}
      finalFocusEl={() => (mayBeGone.current ? appsHeading() : null)}
      onClose={onClose}
    >
      <Text overflowWrap="anywhere">
        {app.name} will stop working at once for everyone in the household who allowed it. To use it again, you would register it again
        and give it a new client ID and secret.
      </Text>
    </FormDialog>
  );
}
