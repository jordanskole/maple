// The AWS entry for chat, apart from the API's because of DuckDB's size.
import { S3Client } from "@aws-sdk/client-s3";
import { s3FileStore } from "@maple/datasets";
import { cognitoTokenVerifier, loadPrisma } from "@maple/identity/aws";
import { createApi } from "../shared/api.js";
import { identityFrom, lambdaHandler, requireEnv } from "../shared/lambda.js";
import { CHAT_ROUTES } from "./routes.js";

export const handler = lambdaHandler(async () => {
  const store = s3FileStore(new S3Client({}), requireEnv("DATASETS_BUCKET"));
  const identityOf = identityFrom(cognitoTokenVerifier({ userPoolId: requireEnv("USER_POOL_ID"), webClientId: requireEnv("WEB_CLIENT_ID") }));
  return createApi(CHAT_ROUTES, { prisma: await loadPrisma(), store, identityOf });
});
