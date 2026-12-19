// The AWS entry for the run log, apart from the API's because of DuckDB's size.
import { S3Client } from "@aws-sdk/client-s3";
import { s3FileStore } from "@maple/datasets";
import { cognitoTokenVerifier, loadPrisma } from "@maple/identity/aws";
import { createApi } from "../shared/api.js";
import { identityFrom, lambdaHandler, requireEnv } from "../shared/lambda.js";
import { RUNS_ROUTES } from "./runs-routes.js";

export const handler = lambdaHandler(async () => {
  const store = s3FileStore(new S3Client({}), requireEnv("DATASETS_BUCKET"));
  const identityOf = identityFrom(cognitoTokenVerifier({ userPoolId: requireEnv("USER_POOL_ID"), webClientId: requireEnv("WEB_CLIENT_ID") }));
  return createApi(RUNS_ROUTES, { prisma: await loadPrisma(), store, identityOf });
});
