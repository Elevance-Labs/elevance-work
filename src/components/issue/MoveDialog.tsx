// Moving an issue somewhere else (Triage, the Worklog, the Board, an open
// cycle), from the issue's ⋯ menu; for admins and managers (issues_guard).
import { useRef, useState } from 'react'
import { FormControlLabel, Radio, RadioGroup, Typography } from '@mui/material'
import type { PlaceTarget } from '../../lib/cycles'
import { FormDialog } from '../common'

export default function MoveDialog({ issueKey, targets, here, hereName, onMove, onClose }: {
  issueKey: string
  targets: PlaceTarget[]
  // Where it is now: its key among the targets (it may be none of them), and in words.
  here: string
  hereName: string
  /** Moves it: why it couldn't, or null. */
  onMove: (to: PlaceTarget) => Promise<string | null>
  onClose: () => void
}) {
  const [to, setTo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const moving = useRef(false)

  async function move() {
    const target = targets.find((t) => t.key === to)
    if (!target) return setError('Choose where to move it.')
    if (moving.current) return
    moving.current = true
    setBusy(true)
    setError(null)
    const failed = await onMove(target)
    moving.current = false
    setBusy(false)
    if (failed) setError(failed)
  }

  return (
    <FormDialog open title={`Move ${issueKey}`} submitLabel="Move" maxWidth="xs" busy={busy} error={error} onSubmit={move} onClose={onClose}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>It’s in {hereName} now. Its sub-tasks go with it.</Typography>
      <RadioGroup aria-label="Move to" value={to} onChange={(e) => setTo(e.target.value)}>
        {targets.filter((t) => t.key !== here).map((t) => (
          <FormControlLabel key={t.key} value={t.key} control={<Radio />} label={t.label} />
        ))}
      </RadioGroup>
    </FormDialog>
  )
}
