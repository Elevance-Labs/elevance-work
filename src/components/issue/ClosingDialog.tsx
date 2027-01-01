// What keeps issues from being closed: their flag, and their sub-tasks still
// open. Each is cleared from here (saved as it's pressed), and then they can
// be closed. A sub-task is asked which done status it takes, when there is a
// choice. Opened by ./closing.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Menu, MenuItem, Stack, Typography } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import FlagIcon from '@mui/icons-material/Flag'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/constants'
import { isDone, isWaiting } from '../../lib/issues'
import { canMove, closingNeeds } from '../../lib/workflow'
import type { Issue, ProjectStatus } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { useProjectMeta } from '../../workspace/useProjectMeta'
import { emitIssueChange } from '../../workspace/issueEvents'
import { IssueKey, IssueStatus, StatusLozenge, TypeIcon } from '../IssueBits'
import { useIssueHref } from '../useIssueHref'
import { setIssueFlag } from './flagging'

/** An issue that can't be closed yet, with the sub-tasks that were open. */
export interface Held {
  issue: Issue
  subtasks: Issue[]
}

export interface Asked {
  held: Held[]
  // Everything being closed, held or not.
  closing: Issue[]
  go: () => void
}

/** Closes a sub-task: as the one status it can take, named, or as the one picked from a menu. */
function CloseAs({ subtask, choices, loading, disabled, onPick }: {
  subtask: Issue
  // The done statuses it may take; at least one.
  choices: ProjectStatus[]
  loading: boolean
  disabled: boolean
  onPick: (statusId: string) => void
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const only = choices.length === 1 ? choices[0] : null
  return (
    <>
      <Button size="small" variant="outlined" sx={{ flexShrink: 0 }} loading={loading} disabled={disabled}
        aria-label={only ? `Close ${subtask.key} as ${only.name}` : `Close ${subtask.key} as…`}
        {...(!only && { 'aria-haspopup': 'menu' as const, 'aria-expanded': !!anchor, endIcon: <ExpandMoreIcon /> })}
        onClick={(e) => (only ? onPick(only.id) : setAnchor(e.currentTarget))}>
        {only ? `Close as ${only.name}` : 'Close as'}
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}
        slotProps={{ list: { dense: true, 'aria-label': `Close ${subtask.key} as` } }}>
        {choices.map((c) => (
          <MenuItem key={c.id} onClick={() => { setAnchor(null); onPick(c.id) }}><StatusLozenge status={c} /></MenuItem>
        ))}
      </Menu>
    </>
  )
}

export default function ClosingDialog({ asked, onChanged, onClose }: { asked: Asked; onChanged?: () => void; onClose: () => void }) {
  const { projectById, statusesOf, typeById } = useWorkspace()
  const href = useIssueHref()
  const [held, setHeld] = useState(asked.held)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const projectId = asked.closing[0].project_id
  const project = projectById(projectId)
  const meta = useProjectMeta(projectId)
  const statuses = statusesOf(projectId)

  const needsOf = (h: Held) => closingNeeds(!!h.issue.flag_reason, h.subtasks.filter((s) => !isDone(s, statuses)).length)
  const ready = held.every((h) => !needsOf(h))
  const one = held.length === 1 ? held[0] : null
  const all = asked.closing.length === 1 ? asked.closing[0].key : `${asked.closing.length} issues`

  /** The done statuses the workflow lets a sub-task take from where it is. */
  const closesAs = (s: Issue) => {
    const waiting = isWaiting(s, statuses.find((x) => x.id === s.status_id))
    return statuses.filter((x) => x.category === 'done' &&
      (waiting || (!!project && !!meta && canMove(project, meta.transitions, s.status_id, x.id))))
  }

  async function clear(issue: Issue, patch: Partial<Issue>, write: () => Promise<string | null>) {
    setBusy(issue.id)
    setError(null)
    const failed = await write()
    setBusy(null)
    if (failed) return setError(failed)
    const patched = (i: Issue) => (i.id === issue.id ? { ...i, ...patch } : i)
    setHeld((rows) => rows.map((h) => ({ issue: patched(h.issue), subtasks: h.subtasks.map(patched) })))
    onChanged?.()
  }
  const unflag = (issue: Issue) => clear(issue, { flag_reason: null }, () => setIssueFlag(issue.id, null))
  const closeSubtask = (s: Issue, statusId: string) => clear(s, { status_id: statusId }, async () => {
    const { error: e } = await supabase.from('issues').update({ status_id: statusId }).eq('id', s.id)
    if (e) return errorMessage(e, `${s.key} wasn’t closed.`)
    emitIssueChange(s.id)
    return null
  })

  const flagRow = (issue: Issue) => (
    <Stack direction="row" spacing={1} data-closing-flag={issue.key} sx={{ alignItems: 'center', py: 0.5 }}>
      <FlagIcon sx={{ color: 'error.main', fontSize: 20, flexShrink: 0 }} />
      <Typography variant="body2" sx={{ flexGrow: 1, minWidth: 0, maxHeight: 120, overflowY: 'auto', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
        {issue.flag_reason}
      </Typography>
      <Button size="small" variant="outlined" color="error" aria-label={`Remove the flag on ${issue.key}`} sx={{ flexShrink: 0 }}
        loading={busy === issue.id} disabled={!!busy} onClick={() => unflag(issue)}>
        Remove flag
      </Button>
    </Stack>
  )

  const subtaskRow = (s: Issue) => {
    const done = isDone(s, statuses)
    const choices = closesAs(s)
    return (
      <Box key={s.id} data-closing-subtask={s.key}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', py: 0.5 }}>
          <TypeIcon type={typeById(s.type_id)} />
          <IssueKey issueKey={s.key} done={done} />
          <Typography component={Link} to={href(s.key)} onClick={onClose} variant="body2" noWrap
            sx={{ flexGrow: 1, minWidth: 0, color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>
            {s.title}
          </Typography>
          <IssueStatus issue={s} />
          {/* Flagged itself, that goes first. */}
          {!done && !s.flag_reason && choices.length > 0 && (
            <CloseAs subtask={s} choices={choices} loading={busy === s.id} disabled={!!busy} onPick={(id) => closeSubtask(s, id)} />
          )}
        </Stack>
        {!done && s.flag_reason && <Box sx={{ pl: 3.5 }}>{flagRow(s)}</Box>}
        {!done && !s.flag_reason && !choices.length && (
          <Typography variant="caption" component="div" sx={{ pl: 3.5, color: 'text.secondary' }}>
            The workflow doesn’t close it from this status: open it to move it on first.
          </Typography>
        )}
      </Box>
    )
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="closing-title">
      <DialogTitle id="closing-title">
        {ready ? `Close ${all}?` : one ? `${one.issue.key} can’t be closed yet` : `${held.length} issues can’t be closed yet`}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" role="status" sx={{ color: 'text.secondary', mb: 1.5 }}>
          {ready ? 'Nothing is in the way any more.' : one ? `First ${needsOf(one)}.` : 'First clear what’s in the way of each.'}
        </Typography>
        <Stack spacing={2}>
          {held.map((h) => (
            <Box key={h.issue.id} data-closing={h.issue.key}>
              {!one && <Typography variant="subtitle2" noWrap>{h.issue.key} {h.issue.title}</Typography>}
              {h.issue.flag_reason && flagRow(h.issue)}
              {h.subtasks.map(subtaskRow)}
            </Box>
          ))}
        </Stack>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={!!busy}>Cancel</Button>
        <Button variant="contained" disabled={!ready || !!busy}
          onClick={() => {
            onClose()
            asked.go()
          }}>
          Close {all}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
