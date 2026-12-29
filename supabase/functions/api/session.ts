// Who is calling, from the Authorization header:
//   * an app a person connected (ChatGPT, Claude): the session Supabase Auth's
//     OAuth server gave it, which names the app (client_id);
//   * an API token (elw_…), made in the app: exchanged here for a session of
//     its person that lives two minutes and names itself the same way.
// Both read and write as the person under RLS, where a session with a
// client_id is nobody's admin and deletes nothing (via_api). A session of the
// app itself is refused: it would come without those limits.
import { claimsOf } from "../_shared/jwt.ts";
import { ApiError, type Db } from "./base.ts";
import type { Setup } from "./ops.ts";
import { scopesFrom } from "./tools.ts";

interface TokenRow {
  id: string
  profile_id: string | null
  user_id: string | null
  project_id: string | null
  scopes: string[]
}

export interface Clients {
  /** Service role. */
  admin: () => Db
  /** A client acting with this Authorization header. */
  as: (authorization: string) => Db
  /** Signs a short session for an auth user; null when no key is set. */
  mint: (userId: string) => Promise<string | null>
}

const bytes = (s: string) => new TextEncoder().encode(s);
const base64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * A session for an auth user, for two minutes. `key` is the project's JWT
 * signing key: an ES256 private key as a JWK, or the legacy secret (HS256).
 */
export async function mintSession(userId: string, key: string, issuer: string, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000);
  const jwk = key.trim().startsWith("{") ? JSON.parse(key) as JsonWebKey & { kid?: string } : null;
  if (jwk && (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d)) throw new Error("API_JWT_KEY must be an ES256 private key (JWK) or the legacy JWT secret");
  const header = jwk ? { alg: "ES256", typ: "JWT", ...(jwk.kid ? { kid: jwk.kid } : {}) } : { alg: "HS256", typ: "JWT" };
  const claims = { iss: issuer, sub: userId, aud: "authenticated", role: "authenticated", client_id: "api-token", iat, exp: iat + 120 };
  const unsigned = `${base64url(bytes(JSON.stringify(header)))}.${base64url(bytes(JSON.stringify(claims)))}`;
  const signer = jwk
    ? await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
    : await crypto.subtle.importKey("raw", bytes(key.trim()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign(jwk ? { name: "ECDSA", hash: "SHA-256" } : "HMAC", signer, bytes(unsigned));
  return `${unsigned}.${base64url(new Uint8Array(signature))}`;
}

const value = async <T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as T;
};

/** The caller, or null when the header lets nobody in (a 401). */
export async function callerFrom(authorization: string | null, clients: Clients): Promise<Omit<Setup, "link"> | null> {
  const bearer = /^Bearer\s+(\S+)$/i.exec(authorization ?? "")?.[1];
  if (!bearer) return null;

  if (/^elw_/i.test(bearer)) {
    if (!/^elw_[0-9a-f]{64}$/i.test(bearer)) return null;
    const admin = clients.admin();
    const token = (await value<TokenRow[] | null>(admin.rpc("api_token_use", { p_token: bearer })))?.[0];
    if (!token) return null;
    const scopes = scopesFrom(token.scopes);
    let person: Db | undefined;
    if (scopes.includes("read")) {
      const session = token.user_id ? await clients.mint(token.user_id) : null;
      if (!session) {
        throw new ApiError(503, token.user_id
          ? "API tokens for everything aren't set up yet: an admin sets API_JWT_KEY for the api function (see the README)."
          : "This token's person has never signed in to Elevance Work.");
      }
      person = clients.as(`Bearer ${session}`);
    }
    return {
      admin, person,
      caller: {
        profileId: token.profile_id, scopes,
        role: (projectId) => value(admin.rpc("api_token_role", { p_token: token.id, p_project: projectId })),
      },
    };
  }

  // Unchecked here: PostgREST checks its signature on the first read, below.
  if (!claimsOf(bearer)?.client_id) return null;
  const person = clients.as(`Bearer ${bearer}`);
  // PostgREST refuses a forged or expired one here; null: not an active person.
  const { data: me, error } = await person.rpc("current_profile_id");
  if (error || !me) return null;
  return {
    admin: clients.admin(), person,
    caller: { profileId: me as string, scopes: scopesFrom(["write"]), role: (projectId) => value(person.rpc("project_role_of", { p_project: projectId })) },
  };
}
