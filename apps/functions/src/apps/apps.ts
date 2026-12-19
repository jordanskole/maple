// Connected apps: registering and removing them for the household, and a person allowing one for themselves.
// An app is a Cognito client plus our row. The row decides: a client without one opens nothing.
import type { AppClientStore } from "@maple/identity/aws";
import {
  allowApp,
  appNameTaken,
  createApp,
  disconnectApp,
  findApp,
  findAppByClientId,
  listApps,
  listConnectedApps,
  removeApp,
  serializable,
  type AppRow,
  type ConnectedAppRow,
  type Prisma,
  type PrismaClient,
} from "@maple/prisma";
import {
  appPermissions,
  hasPermission,
  PERMISSIONS,
  type AppIdResponse,
  type AppListResponse,
  type AppRequestResponse,
  type ConnectedApp,
  type ConnectedAppsResponse,
  type RegisterAppRequest,
  type RegisterAppResponse,
  type RegisteredApp,
} from "@maple/schema";
import { assertHolds, identityOfCaller, loadCaller, type Caller } from "../shared/caller.js";
import { ApiError } from "../shared/errors.js";

export type AppsDeps = { prisma: PrismaClient; appClients: AppClientStore };

type Tx = Prisma.TransactionClient;

/** One answer for an unknown app, a removed one and another household's, so it says nothing about which. */
const noSuchApp = () => new ApiError("NOT_FOUND", "There is no such app.");

function toRegisteredApp(app: AppRow & { registeredBy: string | null; people: number }): RegisteredApp {
  return {
    id: app.id,
    name: app.name,
    clientId: app.clientId,
    redirectUrls: app.redirectUrls,
    scopes: app.scopes,
    registeredBy: app.registeredBy,
    registeredAt: app.createdAt.toISOString(),
    people: app.people,
  };
}

/** `scopes` is what the app can do for this person now, which may be less than their grant holds. */
function toConnectedApp(app: ConnectedAppRow, permissions: readonly string[]): ConnectedApp {
  return {
    id: app.id,
    name: app.name,
    scopes: appPermissions(app.scopes, permissions),
    allowedAt: app.grantedAt.toISOString(),
    lastUsedAt: app.lastUsedAt?.toISOString() ?? null,
  };
}

// ---- The household's apps ----

export async function listHouseholdApps(deps: AppsDeps, caller: Caller): Promise<AppListResponse> {
  return { apps: (await listApps(deps.prisma, caller.householdId)).map(toRegisteredApp) };
}

/**
 * Register an app: its Cognito client, then its row. Cognito is never called inside a transaction, which can be retried.
 * The secret exists only in this result, so nothing that can fail comes after the row is saved.
 */
export async function registerApp(deps: AppsDeps, caller: Caller, input: RegisterAppRequest): Promise<RegisterAppResponse> {
  const { name, redirectUrls, scopes } = input;
  const check = async (tx: Tx) => {
    const current = await loadCaller(tx, identityOfCaller(caller));
    assertHolds(current, [PERMISSIONS.CREATE_APP_HOUSEHOLD]);
    if (!scopes.every((scope) => hasPermission(current.permissions, scope))) {
      throw new ApiError("FORBIDDEN", "You can't give an app permissions you don't have.");
    }
    if (await appNameTaken(tx, current.householdId, name)) {
      throw new ApiError("CONFLICT", "An app with that name is already registered.");
    }
    return current;
  };

  // Once before making a client, and again in the transaction that writes.
  await serializable(deps.prisma, check);
  const { clientId, clientSecret } = await deps.appClients.create({ name, redirectUrls });
  try {
    const app = await serializable(deps.prisma, async (tx) => {
      const { id: createdById, householdId, displayName } = await check(tx);
      const row = await createApp(tx, { householdId, name, clientId, redirectUrls, scopes, createdById });
      return toRegisteredApp({ ...row, registeredBy: displayName, people: 0 });
    });
    return { app, clientSecret };
  } catch (error) {
    // The first failure is the answer, whatever happens here.
    await deps.appClients.delete(clientId).catch((failure: unknown) =>
      console.error(`Cognito client ${clientId} has no app and was not deleted:`, failure),
    );
    throw error;
  }
}

/**
 * Remove an app for everyone. The transaction cuts it off at once, even if deleting its Cognito client then fails.
 * Repeating the call tries Cognito again.
 */
export async function removeHouseholdApp(deps: AppsDeps, caller: Caller, id: string): Promise<AppIdResponse> {
  const app = await serializable(deps.prisma, async (tx) => {
    const current = await loadCaller(tx, identityOfCaller(caller));
    assertHolds(current, [PERMISSIONS.REMOVE_APP_HOUSEHOLD]);
    const found = await findApp(tx, current.householdId, id);
    if (!found) throw noSuchApp();
    await removeApp(tx, found.id);
    return found;
  });
  try {
    await deps.appClients.delete(app.clientId);
  } catch (error) {
    throw new ApiError("INTERNAL_ERROR", "The app can't be used any more, but removing it didn't finish. Try again.", undefined, {
      cause: error,
    });
  }
  return { id: app.id };
}

// ---- A person's own apps ----

export async function listCallersApps(deps: AppsDeps, caller: Caller): Promise<ConnectedAppsResponse> {
  const apps = await listConnectedApps(deps.prisma, caller.id);
  return { apps: apps.map((app) => toConnectedApp(app, caller.permissions)) };
}

/** What the Allow page shows. The address must be exactly one the app registered, because the page sends people there. */
export async function readAppRequest(
  deps: AppsDeps,
  caller: Caller,
  { clientId, redirectUri }: { clientId: string; redirectUri: string },
): Promise<AppRequestResponse> {
  const app = await findAppByClientId(deps.prisma, clientId);
  if (!app || app.removedAt || app.householdId !== caller.householdId) throw noSuchApp();
  if (!app.redirectUrls.includes(redirectUri)) {
    throw new ApiError("VALIDATION_ERROR", "This app didn't give an address it's registered with.");
  }
  return { id: app.id, name: app.name, scopes: appPermissions(app.scopes, caller.permissions) };
}

/**
 * Allow an app to act for the caller. The grant holds every scope the app registered, not only the ones the caller
 * holds: each request is narrowed to what they hold then.
 */
export async function allowForCaller(deps: AppsDeps, caller: Caller, id: string): Promise<ConnectedApp> {
  return serializable(deps.prisma, async (tx) => {
    const current = await loadCaller(tx, identityOfCaller(caller));
    const app = await findApp(tx, current.householdId, id);
    if (!app || app.removedAt) throw noSuchApp();
    if (appPermissions(app.scopes, current.permissions).length === 0) {
      throw new ApiError("FORBIDDEN", "You don't have any of the permissions this app asks for.");
    }
    await allowApp(tx, { appId: app.id, memberId: current.id, scopes: app.scopes });
    const allowed = (await listConnectedApps(tx, current.id)).find((connected) => connected.id === app.id)!;
    return toConnectedApp(allowed, current.permissions);
  });
}

/** Disconnect an app from the caller. Fine when it isn't connected, and for an app that was removed. */
export async function disconnectForCaller(deps: AppsDeps, caller: Caller, id: string): Promise<AppIdResponse> {
  const app = await findApp(deps.prisma, caller.householdId, id);
  if (!app) throw noSuchApp();
  await disconnectApp(deps.prisma, app.id, caller.id);
  return { id: app.id };
}
