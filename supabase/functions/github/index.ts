// GitHub → issues: records the branches, commits and pull requests that name
// an issue's key, so the issue can show its Development.
//
// Called only by GitHub, as an organisation (or repository) webhook for the
// events: Pushes, Branch or tag creation, Branch or tag deletion, Pull
// requests. There is no user and no JWT; what authenticates the caller is
// GitHub's signature over the body (X-Hub-Signature-256), made with the
// secret typed into the webhook. A delivery with a missing or wrong signature
// is refused before its body is read as anything.
//
// It only ever writes `issue_dev_links` (which clients can read, not write),
// only for keys that are real issues, and nothing a delivery says changes an
// issue itself.
//
// Deploy with:  supabase functions deploy github --no-verify-jwt
// Env: GITHUB_WEBHOOK_SECRET (the webhook's secret; a long random string).
import { adminClient, json, secretMatches } from "../_shared/google.ts";
import { parse } from "./parse.ts";
import { type Db, record } from "./record.ts";

const MAX_BODY = 5_000_000;

async function signatureOf(secret: string, body: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return `sha256=${[...mac].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("GITHUB_WEBHOOK_SECRET");
  if (!secret) return json({ error: "GitHub links are not set up" }, 503);

  const body = await req.text();
  if (body.length > MAX_BODY) return json({ error: "Too large" }, 413);
  if (!secretMatches(req.headers.get("x-hub-signature-256"), await signatureOf(secret, body))) {
    return json({ error: "Bad signature" }, 401);
  }

  // GitHub's default is a form; said here, so the webhook's first ping shows it rather than every push failing.
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) {
    return json({ error: "Set the webhook's content type to application/json" }, 415);
  }

  const event = req.headers.get("x-github-event") ?? "";
  if (event === "ping") return json({ ok: true });

  try {
    // The client's own types are deeper than Db needs to say.
    return json(await record(adminClient() as unknown as Db, parse(event, JSON.parse(body))));
  } catch (e) {
    console.error("github:", e);
    // GitHub retries nothing on its own, but shows the failure against the delivery, where it can be redelivered.
    return json({ error: "Could not record that delivery" }, 500);
  }
});
