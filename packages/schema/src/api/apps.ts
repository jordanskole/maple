import { z } from "zod";
import { APP_SCOPES } from "../identity/apps.js";

/** Hosts where a redirect may use plain `http`: the person's own machine, for apps that run on it. */
const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Text that `new URL` would repair instead of refusing: spaces, invisible characters, backslashes. Redirects match by
 * exact string, so a repaired one would be registered and then never match.
 */
const REPAIRED = /[\s\\\p{C}]/u;
/** The scheme, two slashes and a host, with no `@`. The parser also accepts other shapes, such as `https:a.example`. */
const PLAIN_START = /^https?:\/\/[^/?#@]+(?:[/?]|$)/;

/** A colon with no port or a port with leading zeros, which the parser would rewrite (`:`, `:080`), or port 0, where nothing can listen. */
const ODD_PORT = /^https?:\/\/[^/?#]*:(?:|0\d*)(?:[/?]|$)/;

/** The scheme's own default port. The parser drops it, so a library that tidies the address would never match the one registered. */
const DEFAULT_PORT = /^(?:https:\/\/[^/?#]*:443|http:\/\/[^/?#]*:80)(?:[/?]|$)/;

/** The host of a plain `http` address as typed, without its port. The parser rewrites hosts (`127.1`, `LOCALHOST`), so it can't say what was typed. */
const HTTP_HOST = /^http:\/\/([^/?]+?)(?::\d*)?(?:[/?]|$)/;

const parsed = (value: string) => {
  // `URL.canParse` is missing before Safari 17, and the web app's form uses this too.
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

/**
 * Where an app may send a person back to. `https`, or `http` on the person's own machine, with no
 * fragment and no credentials. Redirects match by exact string, so the input is returned unchanged.
 */
export const RedirectUrlSchema = z
  .string()
  .max(1024, "Use 1024 characters or fewer")
  .refine((value) => {
    if (REPAIRED.test(value) || value.includes("#") || !PLAIN_START.test(value) || ODD_PORT.test(value)) return false;
    const url = parsed(value);
    if (url === null) return false;
    if (url.protocol === "https:") return true;
    const host = HTTP_HOST.exec(value)?.[1];
    return host !== undefined && LOOPBACK_HOSTS.includes(host);
  }, "Use an https address, or http on localhost")
  .refine((value) => !DEFAULT_PORT.test(value), "Leave out the port: 443 is the default for https, and 80 for http");
export type RedirectUrl = z.infer<typeof RedirectUrlSchema>;

const AppScopeSchema = z.enum(APP_SCOPES);

/** `POST /v1/apps`: a parent registers an app. */
export const RegisterAppRequestSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80, "Use 80 characters or fewer"),
  redirectUrls: z
    .array(RedirectUrlSchema)
    .min(1, "Add a redirect address")
    .max(10, "Use 10 redirect addresses or fewer")
    .refine((urls) => new Set(urls).size === urls.length, "Each redirect address can be added once"),
  scopes: z
    .array(AppScopeSchema)
    .min(1, "Choose at least one scope")
    .refine((scopes) => new Set(scopes).size === scopes.length, "Each scope can be chosen once"),
});
export type RegisterAppRequest = z.infer<typeof RegisterAppRequestSchema>;

/** An app as the household's parents see it. `scopes` is read as any strings: a read shape never refuses what was stored. `appPermissions` is what ignores a scope apps may not hold. */
export const RegisteredAppSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  clientId: z.string(),
  redirectUrls: z.array(z.string()),
  scopes: z.array(z.string()),
  registeredBy: z.string().nullable(),
  registeredAt: z.iso.datetime(),
  people: z.number().int(),
});
export type RegisteredApp = z.infer<typeof RegisteredAppSchema>;

/** `GET /v1/apps`. */
export const AppListResponseSchema = z.object({ apps: z.array(RegisteredAppSchema) });
export type AppListResponse = z.infer<typeof AppListResponseSchema>;

/** The reply to a registration: the one time the secret is shown. */
export const RegisterAppResponseSchema = z.object({ app: RegisteredAppSchema, clientSecret: z.string() });
export type RegisterAppResponse = z.infer<typeof RegisterAppResponseSchema>;

/** An app a person has allowed. */
export const ConnectedAppSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  scopes: z.array(z.string()),
  allowedAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export type ConnectedApp = z.infer<typeof ConnectedAppSchema>;

/** `GET /v1/apps/connected`. */
export const ConnectedAppsResponseSchema = z.object({ apps: z.array(ConnectedAppSchema) });
export type ConnectedAppsResponse = z.infer<typeof ConnectedAppsResponseSchema>;

/** An app asking a person for access: only the scopes the person holds. */
export const AppRequestResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  scopes: z.array(z.string()),
});
export type AppRequestResponse = z.infer<typeof AppRequestResponseSchema>;

/** The reply to removing an app, or to a person disconnecting one. */
export const AppIdResponseSchema = z.object({ id: z.uuid() });
export type AppIdResponse = z.infer<typeof AppIdResponseSchema>;
