// The status field of an issue in Triage or the Worklog. Open, it has no
// status: the field says where it waits, and in the Worklog an admin or
// manager may close it there (an epic is only ever finished so); closed, they
// may reopen it. issues_guard decides.
import { MenuItem, Stack, TextField, Typography } from '@mui/material'
import { PLACE_LABELS } from '../../lib/constants'
import { firstStatus, isWaiting } from '../../lib/issues'
import type { Issue, IssueLevel, ProjectStatus } from '../../lib/types'
import { StatusLozenge, WaitingLozenge } from '../IssueBits'
import { statusFieldSx } from '../statusTint'

const OPEN = 'open'

export default function WaitingStatus({ issue, level, statuses, plans, plannable, childIssues, onChange }: {
  issue: Issue
  level: IssueLevel
  // The project's, in order.
  statuses: ProjectStatus[]
  // Whoever is looking places issues (an admin or manager).
  plans: boolean
  // The project has a Board or Cycles to plan it into.
  plannable: boolean
  childIssues: Issue[]
  onChange: (statusId: string) => void
}) {
  const status = statuses.find((s) => s.id === issue.status_id)
  const open = isWaiting(issue, status)
  const done = statuses.filter((s) => s.category === 'done')
  const isClosed = (i: Issue) => done.some((s) => s.id === i.status_id)
  const first = firstStatus(issue.project_id, statuses)
  const help = !open
    ? undefined
    : issue.place === 'triage'
      ? 'No status until it’s accepted'
      : level === 'epic'
        ? childIssues.length ? `${childIssues.filter(isClosed).length} of ${childIssues.length} issues done` : 'Open until it’s closed'
        : level === 'subtask'
          ? 'No status until its parent is planned'
          : plannable ? 'No status until it’s planned' : 'Open until it’s closed'
  // Closed in the Worklog only: what's in Triage is accepted or declined.
  const choices = done.filter((s) => issue.place === 'worklog' || s.id === issue.status_id)
  return (
    <TextField select fullWidth label="Status" value={open ? OPEN : issue.status_id} helperText={help}
      disabled={!plans || (open && !choices.length)}
      onChange={(e) => (e.target.value === OPEN ? first && onChange(first.id) : onChange(e.target.value))}
      sx={statusFieldSx(open ? null : status?.category ?? 'done')}
      slotProps={{ select: { renderValue: () => (open ? PLACE_LABELS[issue.place] : status?.name ?? '—') } }}>
      <MenuItem value={OPEN}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          {!open && <Typography variant="body2">Reopen in</Typography>}
          <WaitingLozenge place={issue.place} />
        </Stack>
      </MenuItem>
      {choices.map((s) => (
        <MenuItem key={s.id} value={s.id}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            {open && <Typography variant="body2">Close as</Typography>}
            <StatusLozenge status={s} />
          </Stack>
        </MenuItem>
      ))}
    </TextField>
  )
}
