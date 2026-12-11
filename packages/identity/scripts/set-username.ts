import { setUsername } from "../src/aws/accounts.js";
import { awsAccountDeps, requireArg } from "./aws-deps.js";

/** Change the username someone signs in with: AWS_PROFILE=<profile> npm run set-username --workspace=@maple/identity -- --from <old> --to <new> */
const { accounts, close } = await awsAccountDeps();
try {
  await setUsername(accounts, { from: requireArg("from"), to: requireArg("to") });
  console.log("Username changed.");
} finally {
  await close();
}
