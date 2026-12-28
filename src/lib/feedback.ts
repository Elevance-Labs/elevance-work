// A bug report or suggestion about the app, sent through the `feedback` Edge
// Function to the team's Google Chat space. The function adds who it is from.
import { supabase } from './supabase'

export type FeedbackKind = 'bug' | 'suggestion'

// Mirrored by MAX_FEEDBACK in supabase/functions/feedback/message.ts.
export const MAX_FEEDBACK = 4000

/** Sends it; what went wrong in words, or null once it is in the space. */
export async function sendFeedback(kind: FeedbackKind, message: string): Promise<string | null> {
  const { error } = await supabase.functions.invoke('feedback', { body: { kind, message } })
  if (!error) return null
  const context = (error as { context?: { json?: () => Promise<{ error?: string }> } }).context
  const said = await context?.json?.().then((b) => b?.error).catch(() => undefined)
  return said ?? 'It couldn’t be sent right now. Try again in a moment.'
}
