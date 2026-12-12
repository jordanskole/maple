import { isIPv4 } from "node:net";

/** Throws unless `host` is a loopback address: the dev entry trusts a header, so it must not be reachable from elsewhere. */
export function assertLoopback(host: string): void {
  if (host === "localhost" || host === "::1" || (isIPv4(host) && host.startsWith("127."))) return;
  throw new Error(`${host} is not a loopback address. The local API trusts the x-maple-dev-member header, so it only listens on loopback.`);
}
