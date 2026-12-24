// Moving an issue somewhere else (Triage, the Worklog, the Board, an open
// cycle), from the issue's ⋯ menu; for admins and managers (issues_guard).
// Going to the Board or a cycle without an owner, it asks who that is.
import { useRef, useState } from 'react'
import { FormControlLabel, Radio, RadioGroup, Typography } from '@mui/material'
import type { PlaceTarget } from '../../lib/cycles'
import type { Profile } from '../../lib/types'
import { FormDialog } from '../common'
import { PersonPicker } from '../pickers'

export default function MoveDialog({ issueKey, targets, here, hereName, needsOwner, people, onMove, onClose }: {
  issueKey: string
  targets: PlaceTarget[]
  // Where it is now: its key among the targets (it may be none of them), and in words.
  here: string
  hereName: string
  /** Would it go there without the owner it needs? */
  needsOwner: (to: PlaceTarget) => boolean
  // Who may own it.
  people: Profile[]
  /** Moves it (to a new owner, if it needed one): why it couldn't, or null. */
  onMove: (to: PlaceTarget, owner: string | null) => Promise<string | null>
  onClose: () => void
}) {
  const [to, setTo] = useState('')
  const [owner, setOwner] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const moving = useRef(false)

  const target = targets.find((t) => t.key === to)
  const asksOwner = !!target && needsOwner(target)

  async function move() {
    if (!target) return setError('Choose where to move it.')
    if (asksOwner && !owner) return setError('Choose an owner: work on the Board or in a cycle needs one.')
    if (moving.current) return
    moving.current = true
    setBusy(true)
    setError(null)
    const failed = await onMove(target, asksOwner ? owner : null)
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
      {asksOwner && <PersonPicker label="Owner" value={owner} options={people} noneLabel="No owner" required onChange={setOwner} />}
    </FormDialog>
  )
}
