// What a session says about itself.

/** A JWT's claims, its signature unchecked: only for one the gateway or PostgREST checks. */
export function claimsOf(jwt: string): Record<string, unknown> | null {
  try {
    const part = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (c) => c.charCodeAt(0))));
    return claims && typeof claims === "object" ? claims : null;
  } catch {
    return null;
  }
}

/**
 * Whether an app acts here for a person (ChatGPT, Claude, an API token),
 * rather than the person in el-work: as via_api() in the database. Only the
 * api function serves apps; the others refuse them.
 */
export const viaApi = (authorization: string) => !!claimsOf(authorization.replace(/^Bearer\s+/i, ""))?.client_id;
