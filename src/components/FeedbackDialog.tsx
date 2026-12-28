// Reports a bug in the app or suggests something, from the foot of the
// navigation: one or the other, and a message. It goes to the team's Google
// Chat space with your name and email (the `feedback` Edge Function).
import { useState } from 'react'
import { TextField, ToggleButton, ToggleButtonGroup } from '@mui/material'
import BugReportOutlinedIcon from '@mui/icons-material/BugReportOutlined'
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined'
import { MAX_FEEDBACK, sendFeedback, type FeedbackKind } from '../lib/feedback'
import { FormDialog } from './common'

const KINDS = [
  { value: 'bug', label: 'Bug', icon: BugReportOutlinedIcon, ask: 'What went wrong, and what were you doing?' },
  { value: 'suggestion', label: 'Suggestion', icon: LightbulbOutlinedIcon, ask: 'What would make it better?' },
] as const

export default function FeedbackDialog({ onSent, onClose }: { onSent: () => void; onClose: () => void }) {
  const [kind, setKind] = useState<FeedbackKind>('bug')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send() {
    if (busy) return
    if (!message.trim()) return setError('Write a message first.')
    setBusy(true)
    setError(null)
    const failed = await sendFeedback(kind, message.trim())
    setBusy(false)
    if (failed) return setError(failed)
    onSent()
  }

  return (
    <FormDialog open title="Feedback" submitLabel="Send" busy={busy} error={error} onSubmit={send} onClose={onClose}>
      <ToggleButtonGroup exclusive fullWidth size="small" color="primary" aria-label="Kind" value={kind} disabled={busy}
        onChange={(_, next: FeedbackKind | null) => next && setKind(next)}>
        {KINDS.map(({ value, label, icon: Icon }) => (
          <ToggleButton key={value} value={value} sx={{ gap: 0.75 }}>
            <Icon fontSize="small" />
            {label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <TextField label="Message" required autoFocus multiline minRows={4} maxRows={14} value={message} disabled={busy}
        placeholder={KINDS.find((k) => k.value === kind)!.ask} onChange={(e) => setMessage(e.target.value)}
        slotProps={{ htmlInput: { maxLength: MAX_FEEDBACK } }} />
    </FormDialog>
  )
}
