/**
 * The authorize URL an app is given: our Allow page. No trailing slash, because the router rewrites `/connect/`, and that
 * can change the app's `state`.
 */
export const connectUrl = (origin: string) => `${origin}/connect`;

/** Where an app exchanges its code, and later its refresh token: Cognito itself. */
export const tokenUrl = (cognitoDomain: string) => new URL("/oauth2/token", cognitoDomain).href;
