// The issue's release: the open ones to choose from, the released ones behind
// "Show past releases", in a menu about six rows tall however many there are.
// Under it, how long the release has: whoever works on the issue sees it.
import { useLayoutEffect, useRef, useState } from 'react'
import { MenuItem, TextField, type PopoverActions } from '@mui/material'
import { releaseChoices, releaseCountdown } from '../../lib/releases'
import type { Release } from '../../lib/types'

// The menu row that shows and hides the past releases; never saved.
const PAST = 'past-releases'

export default function ReleaseField({ value: saved, releases, disabled, onChange }: {
  value: string | null
  releases: Release[]
  disabled?: boolean
  /** Saves it; settles once saved or refused. */
  onChange: (id: string | null) => Promise<unknown>
}) {
  // What was just chosen shows at once, while it saves; refused, the saved one is back.
  const [saving, setSaving] = useState<{ id: string | null } | null>(null)
  const value = saving ? saving.id : saved
  const [open, setOpen] = useState(false)
  const [pastShown, setPastShown] = useState(false)
  const menu = useRef<PopoverActions>(null)
  const pastRow = useRef<HTMLLIElement>(null)

  const { offered, past } = releaseChoices(releases, value, pastShown)
  const release = releases.find((r) => r.id === value)
  const due = release ? releaseCountdown(release) : null

  // The longer menu is placed again so it stays on the screen, with the past releases in view.
  useLayoutEffect(() => {
    if (!pastShown) return
    menu.current?.updatePosition()
    pastRow.current?.scrollIntoView?.({ block: 'start' })
  }, [pastShown])

  const choose = async (id: string | null) => {
    const choice = { id }
    setSaving(choice)
    await onChange(id)
    // Unless another was chosen meanwhile.
    setSaving((now) => (now === choice ? null : now))
  }

  const row = (r: Release) => (
    <MenuItem key={r.id} value={r.id}>{r.name}{r.status === 'released' ? ' (released)' : ''}</MenuItem>
  )

  return (
    <TextField select label="Release" value={value ?? ''} disabled={disabled} fullWidth
      helperText={due?.text} data-release-due={due?.tone}
      onChange={(e) => { if (e.target.value !== PAST) void choose(e.target.value || null) }}
      slotProps={{
        formHelperText: { sx: { mx: 0, fontWeight: due?.tone === 'later' ? undefined : 600,
          color: due && { overdue: 'error.main', soon: 'warning.main', later: 'text.secondary', done: 'success.main' }[due.tone] } },
        select: {
          open,
          onOpen: () => { setPastShown(false); setOpen(true) },
          // Choosing the past releases' row opens them; the menu stays.
          onClose: (e) => { if (!pastRow.current?.contains(e.target as Node)) setOpen(false) },
          // Half a row more than six, so it is plain that it scrolls (rows are taller on a phone).
          MenuProps: { action: menu, slotProps: { paper: { sx: { maxHeight: { xs: 320, sm: 242 } } } } },
        },
      }}>
      {/* One list with keys: a chosen past release changes place in it, not remounted (that would take the focus). */}
      {[
        <MenuItem key="none" value="">None</MenuItem>,
        ...offered.map(row),
        ...(past.length ? [
          <MenuItem key={PAST} ref={pastRow} value={PAST} divider={pastShown} sx={{ color: 'primary.main' }} onClick={() => setPastShown((shown) => !shown)}>
            {pastShown ? 'Hide past releases' : `Show past releases (${past.length})`}
          </MenuItem>,
        ] : []),
        ...(pastShown ? past.map(row) : []),
      ]}
    </TextField>
  )
}
