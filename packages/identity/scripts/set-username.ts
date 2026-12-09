import { setUsername } from "./accounts.js";
import { awsAccountDeps, requireArg } from "./aws-deps.js";

/** Change the username someone signs in with: AWS_PROFILE=<profile> npm run set-username --workspace=@maple/identity -- --from <old> --to <new> */
const deps = await awsAccountDeps();
try {
  await setUsername(deps, { from: requireArg("from"), to: requireArg("to") });
  console.log("Username changed.");
} finally {
  await deps.close();
}
