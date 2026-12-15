import { addMember } from "../src/aws/accounts.js";
import { arg, awsAccountDeps, requireArg } from "./aws-deps.js";

/**
 * Create a member, their Cognito account and the link between them:
 *   AWS_PROFILE=<profile> npm run add-member --workspace=@maple/identity -- \
 *     (--household <id> | --new-household <name> --time-zone <IANA name>) --name <display name> --role <role name> --username <u> [--email <e>]
 * Names are arguments only: never write a real one into the repo.
 */
const { accounts, members, close } = await awsAccountDeps();
try {
  const result = await addMember(accounts, members, {
    householdId: arg("household"),
    newHousehold: arg("new-household"),
    timeZone: arg("time-zone"),
    name: requireArg("name"),
    roleName: requireArg("role"),
    username: requireArg("username"),
    email: arg("email"),
  });
  console.log(`Member ${result.memberId}${result.repaired ? " (link repaired)" : ""}`);
  if (result.password) console.log(`Password (shown once; hand it over, they can change it later): ${result.password}`);
  else console.log("The account already existed; no password was set.");
} finally {
  await close();
}
