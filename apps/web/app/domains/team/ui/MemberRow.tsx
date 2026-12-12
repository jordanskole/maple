import { Badge, Button, Grid, Stack, Text } from "@chakra-ui/react";
import type { TeamMember } from "@maple/schema";
import { useSession } from "~/domains/identity";
import { memberActions } from "../hooks/memberActions";
import type { DialogAction } from "./MemberDialog";
import MemberMenu from "./MemberMenu";

function signInText({ account }: TeamMember): string {
  if (account === null) return "No sign-in yet";
  return account.username ?? "No username";
}

/** One person. On a phone their username and roles sit under their name. */
export default function MemberRow({ member, onAction }: { member: TeamMember; onAction: (action: DialogAction) => void }) {
  const { session } = useSession();
  const actions = memberActions(session, member).filter((action) => action !== "restore");
  const menuActions = actions.filter((action) => action !== "set-up-sign-in");

  return (
    <Stack as="li" direction="row" wrap="wrap" justify="space-between" align="center" gap="3" py="3" borderBottomWidth="1px">
      <Grid flex="1 1 8rem" templateColumns={{ base: "1fr", md: "2fr 2fr 1fr" }} gap={{ base: "1", md: "4" }} alignItems="center">
        <Text fontWeight="medium" overflowWrap="anywhere">
          {member.displayName}
          {member.id === session.memberId && (
            <Text as="span" color="fg.muted" fontWeight="normal">
              {" "}
              (you)
            </Text>
          )}
        </Text>
        <Text color="fg.muted" fontSize="sm" overflowWrap="anywhere">
          {signInText(member)}
        </Text>
        <Stack direction="row" gap="1" wrap="wrap">
          {member.roles.map((role) => (
            <Badge key={role.id}>{role.name}</Badge>
          ))}
        </Stack>
      </Grid>
      <Stack direction="row" gap="1" align="center" justify="flex-end" minW={{ md: "40" }}>
        {actions.includes("set-up-sign-in") && (
          <Button
            size="xs"
            variant="outline"
            aria-label={`Set up sign-in for ${member.displayName}`}
            onClick={() => onAction("set-up-sign-in")}
          >
            Set up sign-in
          </Button>
        )}
        {menuActions.length > 0 && <MemberMenu name={member.displayName} actions={menuActions} onAction={onAction} />}
      </Stack>
    </Stack>
  );
}
