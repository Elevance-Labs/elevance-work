// A card's sub-tasks, kept within it rather than as cards of their own: how
// many are done, and below that, opened, each with its status to change. On
// the board a strip at the card's foot; in a list a count on the row and the
// sub-tasks under it. Which are open is the board's to know (IssueBoard).
import { useState, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Box, ButtonBase, LinearProgress, Menu, MenuItem, Paper, Stack, Tooltip, Typography } from '@mui/material'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { isDone } from '../../lib/issues'
import type { DevLink, Issue } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { PullMark } from '../DevLinkBits'
import { FlagMark, IssuePeople, StatusLozenge, TypeIcon } from '../IssueBits'
import { flaggedSx } from '../issue/flagging'
import { useIssueHref } from '../useIssueHref'

export interface SubtasksOf {
  parent: Issue
  subtasks: Issue[]
  open: boolean
  onToggle: () => void
  pulls: Map<string, DevLink>
  // Whether the workflow allows a move.
  may: (from: string, to: string) => boolean
  // Not there for someone who can't change them.
  onStatus?: (subtask: Issue, statusId: string) => void
}

const stop = (e: SyntheticEvent) => e.stopPropagation()

// The card around them is dragged from anywhere on it and opens on a click:
// neither from here. Other keys (the app's shortcuts) go through.
const ownControls = {
  onPointerDown: stop,
  onTouchStart: stop,
  onClick: stop,
  onKeyDown: (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation()
  },
}

function useCount({ parent, subtasks }: SubtasksOf) {
  const statuses = useWorkspace().statusesOf(parent.project_id)
  const done = subtasks.filter((s) => isDone(s, statuses)).length
  return { done, total: subtasks.length, label: `Sub-tasks of ${parent.key}: ${done} of ${subtasks.length} done` }
}

const Arrow = ({ open }: { open: boolean }) => (
  <ExpandMoreIcon sx={{ fontSize: 18, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 150ms' }} />
)

const Count = ({ done, total }: { done: number; total: number }) => (
  <Box component="span" data-subtask-count
    sx={{ bgcolor: 'action.selected', borderRadius: 1, px: 0.75, fontSize: 12, fontWeight: 600, lineHeight: '20px' }}>
    {done}/{total}
  </Box>
)

/** A sub-task's status; for whoever may change it, a menu of the workflow's. */
function StatusMenu({ subtask, may, onStatus }: { subtask: Issue } & Pick<SubtasksOf, 'may' | 'onStatus'>) {
  const { statusById, statusesOf } = useWorkspace()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const status = statusById(subtask.status_id)
  if (!onStatus) return <StatusLozenge status={status} />
  return (
    <>
      <ButtonBase aria-label={`Status of ${subtask.key}: ${status?.name ?? 'none'}`} aria-haspopup="menu" aria-expanded={!!anchor}
        onClick={(e) => setAnchor(e.currentTarget)} sx={{ borderRadius: 0.75, flexShrink: 0, maxWidth: '100%', fontFamily: 'inherit' }}>
        <StatusLozenge status={status} menu />
      </ButtonBase>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} onClick={stop}>
        {[...statusesOf(subtask.project_id)].sort((a, b) => a.position - b.position).map((s) => (
          <MenuItem key={s.id} dense selected={s.id === subtask.status_id} disabled={s.id !== subtask.status_id && !may(subtask.status_id, s.id)}
            onClick={() => {
              setAnchor(null)
              if (s.id !== subtask.status_id) onStatus(subtask, s.id)
            }}>
            {s.name}
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}

function useSubtask(subtask: Issue) {
  const { typeById, statusById } = useWorkspace()
  const href = useIssueHref()(subtask.key)
  const navigate = useNavigate()
  return {
    href,
    type: typeById(subtask.type_id),
    done: statusById(subtask.status_id)?.category === 'done',
    // Anywhere on it opens it, but for what has a click of its own.
    onClick: (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('a, button')) navigate(href)
    },
  }
}

function SubtaskCard({ subtask, pulls, may, onStatus }: { subtask: Issue } & Pick<SubtasksOf, 'pulls' | 'may' | 'onStatus'>) {
  const { href, type, done, onClick } = useSubtask(subtask)
  return (
    <Paper variant="outlined" data-subtask={subtask.key} onClick={onClick}
      sx={[{ p: 1, cursor: 'pointer', '&:hover': { borderColor: 'primary.light' } }, flaggedSx(subtask)]}>
      <Typography component={Link} to={href} variant="body2" sx={{ color: 'text.primary', textDecoration: done ? 'line-through' : 'none',
        overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
        {subtask.title}
      </Typography>
      {/* A long status goes to a line of its own rather than cutting the key. */}
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 0.75, mt: 0.75 }}>
        <TypeIcon type={type} size={16} />
        <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, flexGrow: 1, whiteSpace: 'nowrap' }}>{subtask.key}</Typography>
        <FlagMark issue={subtask} size={16} />
        <PullMark pull={pulls.get(subtask.id)} />
        <StatusMenu subtask={subtask} may={may} onStatus={onStatus} />
        <IssuePeople issue={subtask} />
      </Stack>
    </Paper>
  )
}

/** The foot of a board card, edge to edge (the card's own padding is 1.25). */
export function CardSubtasks(props: SubtasksOf) {
  const { parent, subtasks, open, onToggle, pulls, may, onStatus } = props
  const { done, total, label } = useCount(props)
  return (
    <Box {...ownControls} sx={{ mx: -1.25, mb: -1.25, mt: 1, borderTop: 1, borderColor: 'divider', cursor: 'default',
      borderBottomLeftRadius: 'inherit', borderBottomRightRadius: 'inherit', bgcolor: open ? 'action.hover' : undefined }}>
      <ButtonBase aria-label={label} aria-expanded={open} onClick={onToggle}
        sx={{ width: '100%', gap: 0.75, px: 1.25, pt: 0.75, pb: 0.5, color: 'text.secondary', '&:hover': { bgcolor: 'action.hover' } }}>
        <AccountTreeOutlinedIcon sx={{ fontSize: 16 }} />
        <Typography variant="caption">Sub-tasks</Typography>
        <Count done={done} total={total} />
        <Box sx={{ flexGrow: 1 }} />
        <Arrow open={open} />
      </ButtonBase>
      <LinearProgress aria-hidden variant="determinate" value={(done / total) * 100} color="success"
        sx={{ mx: 1.25, mb: 1, height: 4, borderRadius: 1, bgcolor: 'action.selected' }} />
      {open && (
        <Stack spacing={0.75} role="group" aria-label={`Sub-tasks of ${parent.key}`} sx={{ px: 0.75, pb: 0.75 }}>
          {subtasks.map((s) => <SubtaskCard key={s.id} subtask={s} pulls={pulls} may={may} onStatus={onStatus} />)}
        </Stack>
      )}
    </Box>
  )
}

/** On a list's row: the count, which opens and folds what's under it. */
export function SubtaskToggle(props: SubtasksOf) {
  const { done, total, label } = useCount(props)
  return (
    <Tooltip title={`${done} of ${total} sub-tasks done`}>
      <ButtonBase aria-label={label} aria-expanded={props.open} onClick={props.onToggle}
        sx={{ gap: 0.5, px: 0.5, py: 0.25, borderRadius: 1, flexShrink: 0, color: 'text.secondary', '&:hover': { bgcolor: 'action.hover' } }}>
        <AccountTreeOutlinedIcon sx={{ fontSize: 16 }} />
        <Count done={done} total={total} />
        <Arrow open={props.open} />
      </ButtonBase>
    </Tooltip>
  )
}

function SubtaskRow({ subtask, pulls, may, onStatus }: { subtask: Issue } & Pick<SubtasksOf, 'pulls' | 'may' | 'onStatus'>) {
  const { href, type, done, onClick } = useSubtask(subtask)
  return (
    <Stack direction="row" spacing={1} data-subtask={subtask.key} onClick={onClick}
      sx={[{ alignItems: 'center', pl: { xs: 3, sm: 5 }, pr: 1.5, py: 0.5, cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }, flaggedSx(subtask)]}>
      <TypeIcon type={type} size={16} />
      <Typography variant="body2" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{subtask.key}</Typography>
      <Typography component={Link} to={href} variant="body2" noWrap sx={{ flexGrow: 1, minWidth: 0, color: 'text.primary',
        textDecoration: done ? 'line-through' : 'none', '&:hover': { textDecoration: 'underline' } }}>
        {subtask.title}
      </Typography>
      <FlagMark issue={subtask} />
      <PullMark pull={pulls.get(subtask.id)} size={18} />
      <StatusMenu subtask={subtask} may={may} onStatus={onStatus} />
      <IssuePeople issue={subtask} />
    </Stack>
  )
}

/** Under a list's row, when open. */
export function SubtaskRows({ parent, subtasks, open, pulls, may, onStatus }: SubtasksOf) {
  if (!open) return null
  return (
    <Box role="group" aria-label={`Sub-tasks of ${parent.key}`}
      sx={{ py: 0.5, bgcolor: 'background.subtle', borderBottom: 1, borderColor: 'divider', '&:last-child': { borderBottom: 0 } }}>
      {subtasks.map((s) => <SubtaskRow key={s.id} subtask={s} pulls={pulls} may={may} onStatus={onStatus} />)}
    </Box>
  )
}
