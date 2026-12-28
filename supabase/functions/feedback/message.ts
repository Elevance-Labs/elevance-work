// What a bug report or suggestion looks like in Google Chat, and what counts
// as one. Pure: the browser tests (test/feedback.test.tsx) read it.

export type FeedbackKind = "bug" | "suggestion";

// Mirrored by MAX_FEEDBACK in src/lib/feedback.ts.
export const MAX_FEEDBACK = 4000;

export interface Sender {
  full_name: string;
  email: string;
  title: string | null;
  app_role: string;
}

// The emojis match the icons in the app's dialog (src/components/FeedbackDialog.tsx).
const TITLES: Record<FeedbackKind, string> = { bug: "🐞 Bug report", suggestion: "💡 Suggestion" };

/** Chat renders a little HTML in card text, so anything typed is escaped. */
const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** In plain text Chat reads `<users/all>` as a mention, and `*` as bold. */
const plain = (value: string) => value.replace(/[<>*]/g, "").replace(/\s+/g, " ").trim();

/** The request's kind and words, or what is wrong with them. */
export function readFeedback(body: unknown): { kind: FeedbackKind; message: string } | { error: string } {
  const { kind, message } = (body ?? {}) as Record<string, unknown>;
  if (kind !== "bug" && kind !== "suggestion") return { error: "Say whether it's a bug or a suggestion." };
  const text = typeof message === "string" ? message.trim() : "";
  if (!text) return { error: "Write a message first." };
  if (text.length > MAX_FEEDBACK) return { error: `Keep it under ${MAX_FEEDBACK} characters.` };
  return { kind, message: text };
}

export function feedbackMessage(kind: FeedbackKind, message: string, from: Sender) {
  const line = (topLabel: string, text: string) => ({ decoratedText: { topLabel, text: esc(text), wrapText: true } });
  return {
    text: `${TITLES[kind]} from *${plain(from.full_name)}*`,
    cardsV2: [{
      cardId: "feedback",
      card: {
        header: { title: TITLES[kind], subtitle: "Elevance Work" },
        sections: [
          { widgets: [{ textParagraph: { text: esc(message).replace(/\r?\n/g, "<br>") } }] },
          {
            widgets: [
              line("From", from.full_name),
              line("Email", from.email),
              ...(from.title ? [line("Title", from.title)] : []),
              line("Workspace role", from.app_role === "admin" ? "Admin" : "Member"),
            ],
          },
        ],
      },
    }],
  };
}
