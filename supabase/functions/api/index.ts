// api: a person's work in el-work, for the apps and scripts they let in.
//
//   POST /api/mcp         an MCP server (streamable HTTP, JSON replies): ChatGPT, Claude, Claude Code…
//   POST /api/v1/<tool>   the same tools as plain HTTP (JSON body = the tool's arguments)
//   GET  /api/v1/tools    what the tools are
//   GET  /api/oauth-protected-resource   where an app signs a person in (RFC 9728)
//
// A call carries either the session an app got by OAuth (the person allowed
// it on the app's own page, pages/Authorize) or an API token (elw_…, account
// menu → Connected apps and API tokens, or a project's CI token). session.ts
// says who that is; deployed with --no-verify-jwt, so that is the only gate.
// The tools are in tools.ts, their work in work.ts, personal.ts and tests.ts.
//
// Deploy with:  supabase functions deploy api --no-verify-jwt
// Env: APP_BASE_URL (links to issues), API_JWT_KEY (tokens for everything),
// optional APP_ORIGIN.
import { adminClient, appUrl, corsHeaders, userClient } from "../_shared/google.ts";
import { ApiError, type Args, type Db } from "./base.ts";
import { handleMcp } from "./mcp.ts";
import { Api } from "./ops.ts";
import { callerFrom, mintSession, type Clients } from "./session.ts";
import { TOOLS } from "./tools.ts";

const MAX_BODY = 2_000_000;
const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const BASE = `${PROJECT_URL}/functions/v1/api`;
const METADATA = `${BASE}/oauth-protected-resource`;

const headers = {
  ...corsHeaders,
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
};
const send = (body: unknown, status = 200, more: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...headers, ...(body === null ? {} : { "Content-Type": "application/json" }), ...more },
  });

const clients: Clients = {
  admin: () => adminClient() as unknown as Db,
  as: (authorization) => userClient(authorization) as unknown as Db,
  mint: async (userId) => {
    const key = Deno.env.get("API_JWT_KEY");
    return key ? await mintSession(userId, key, `${PROJECT_URL}/auth/v1`) : null;
  },
};
const link = (path: string) => (Deno.env.get("APP_BASE_URL") ? appUrl(path) : null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  // The path reaches the function as /api/…, with or without what's before it.
  const path = new URL(req.url).pathname.replace(/\/+$/, "").replace(/^\/functions\/v1/, "");
  const route = path.replace(/^\/api(?=\/|$)/, "") || "/";

  if (req.method === "GET" && route === "/oauth-protected-resource") {
    return send({ resource: `${BASE}/mcp`, resource_name: "Elevance Work", authorization_servers: [`${PROJECT_URL}/auth/v1`], bearer_methods_supported: ["header"] });
  }
  if (req.method === "GET" && route === "/v1/tools") return send({ tools: TOOLS });
  if (req.method !== "POST" && route !== "/mcp") return send({ error: "Method not allowed" }, 405, { Allow: "POST" });

  try {
    const caller = await callerFrom(req.headers.get("authorization"), clients);
    if (!caller) {
      // An MCP client reads from this where to send the person to sign in.
      return send({ error: "Connect Elevance Work, or send an API token (Authorization: Bearer elw_…)." }, 401,
        { "WWW-Authenticate": `Bearer resource_metadata="${METADATA}"` });
    }
    // No server-to-client stream: every reply is a JSON response.
    if (req.method !== "POST") return send(null, 405, { Allow: "POST" });

    const raw = await req.text();
    if (raw.length > MAX_BODY) return send({ error: "Too large" }, 413);
    let body: unknown;
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      return route === "/mcp"
        ? send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400)
        : send({ error: "The body must be JSON." }, 400);
    }

    const api = new Api({ ...caller, link });
    if (route === "/mcp") {
      const reply = await handleMcp(body, api.tools, (tool, args) => api.call(tool, args));
      return reply === null ? send(null, 202) : send(reply);
    }
    const tool = /^\/v1\/([a-z_]+)$/.exec(route)?.[1];
    if (!tool) return send({ error: `There's no ${route}. See GET /api/v1/tools.` }, 404);
    return send(await api.call(tool, (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Args));
  } catch (e) {
    if (e instanceof ApiError) return send({ error: e.message }, e.status);
    console.error("api:", e);
    return send({ error: "Something went wrong" }, 500);
  }
});
