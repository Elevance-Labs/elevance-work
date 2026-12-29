// A bug report or suggestion from the app, posted to the team's Google Chat
// space with who sent it.
//
// Called by the browser with the user's session (JWT verified), as
// { kind: "bug" | "suggestion", message }. Who it is from is read here from
// their profile, never taken from the request. Nothing is stored: if Chat
// refuses it, the person is told and still has their words.
//
// The webhook URL is a bearer secret, kept only in the function's secrets.
//
// Deploy with:  supabase functions deploy feedback
// Env: FEEDBACK_CHAT_WEBHOOK_URL, optional APP_ORIGIN (CORS).
import { adminClient, corsHeaders, json, userClient } from "../_shared/google.ts";
import { viaApi } from "../_shared/jwt.ts";
import { feedbackMessage, readFeedback, type Sender } from "./message.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "Sign in first" }, 401);
  if (viaApi(authorization)) return json({ error: "Only from Elevance Work itself" }, 403);
  const { data: me } = await userClient(authorization).rpc("current_profile_id");
  if (!me) return json({ error: "Sign in first" }, 401);

  const webhook = Deno.env.get("FEEDBACK_CHAT_WEBHOOK_URL");
  if (!webhook?.startsWith("https://chat.googleapis.com/")) {
    console.error("feedback: FEEDBACK_CHAT_WEBHOOK_URL is not set to a Google Chat webhook");
    return json({ error: "Feedback isn't set up yet. Ask an admin to finish the set-up." }, 500);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Malformed request" }, 400);
  }
  const feedback = readFeedback(body);
  if ("error" in feedback) return json(feedback, 400);

  try {
    const { data: from, error } = await adminClient().from("profiles")
      .select("full_name, email, title, app_role").eq("id", me as string).single();
    if (error) throw error;
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(feedbackMessage(feedback.kind, feedback.message, from as Sender)),
    });
    if (!res.ok) throw new Error(`Google Chat refused the message: ${res.status} ${await res.text()}`);
    return json({ ok: true });
  } catch (e) {
    // A failed fetch can name the URL, which is the secret: kept out of the log.
    console.error("feedback:", String((e as Error)?.message ?? e).replaceAll(webhook, "<webhook>"));
    return json({ error: "It couldn't be sent right now. Try again in a moment." }, 502);
  }
});
