import type { TokenIdentity } from "@maple/identity/aws";
import type { Context } from "hono";

/** For tests: who is calling, in headers of the tests' own, standing in for a verified token. */
export async function testIdentityOf(c: Context): Promise<TokenIdentity | null> {
  const memberId = c.req.header("x-test-member");
  return memberId === undefined ? null : { memberId, clientId: c.req.header("x-test-app") ?? null };
}
