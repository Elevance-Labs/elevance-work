// A linked page's title and icon, for the web links on an issue: the browser
// can't read other sites itself (CORS, and the app's own content policy).
//
// Called by the browser with the user's session (JWT verified), as { url }.
// Answers { title, icon }, either null when it couldn't be found out: a page
// behind a sign-in, on a private network, or simply down. The person can
// still add the link. Nothing is stored here.
//
// Deploy with:  supabase functions deploy link-preview
// Env: optional APP_ORIGIN (CORS).
import { corsHeaders, json, userClient } from "../_shared/google.ts";
import { viaApi } from "../_shared/jwt.ts";
import { preview, type Network } from "./preview.ts";

const network: Network = {
  fetch: (url, init) => fetch(url, init),
  async resolve(host) {
    const look = async (type: "A" | "AAAA") => await Deno.resolveDns(host, type);
    const found = await Promise.allSettled([look("A"), look("AAAA")]);
    const ips = found.flatMap((f) => (f.status === "fulfilled" ? f.value : []));
    // No answer (or no lookups here): the fetch settles whether the name exists.
    return ips.length ? ips : null;
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "Sign in first" }, 401);
  if (viaApi(authorization)) return json({ error: "Only from Elevance Work itself" }, 403);
  const { data: me } = await userClient(authorization).rpc("current_profile_id");
  if (!me) return json({ error: "Sign in first" }, 401);

  let url: unknown;
  try {
    url = (await req.json())?.url;
  } catch {
    return json({ error: "Malformed request" }, 400);
  }
  if (typeof url !== "string" || url.length > 2048) return json({ error: "Malformed request" }, 400);
  return json(await preview(network, url));
});
