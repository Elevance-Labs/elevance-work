// The small pieces every issue list draws: type and priority icons, the
// status lozenge (or where work waits without one), the key, labels, effort and the people on it; a flagged issue's mark (its
// tint is flaggedSx, in ./issue/flagging).
import { Link } from 'react-router-dom'
import { Box, Chip, Stack, Tooltip, Typography, type SxProps, type Theme } from '@mui/material'
import FlagIcon from '@mui/icons-material/Flag'
import BoltIcon from '@mui/icons-material/Bolt'
import BookmarkIcon from '@mui/icons-material/Bookmark'
import BugReportIcon from '@mui/icons-material/BugReport'
import CheckBoxIcon from '@mui/icons-material/CheckBox'
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown'
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp'
import KeyboardDoubleArrowDownIcon from '@mui/icons-material/KeyboardDoubleArrowDown'
import KeyboardDoubleArrowUpIcon from '@mui/icons-material/KeyboardDoubleArrowUp'
import ScheduleIcon from '@mui/icons-material/Schedule'
import RemoveIcon from '@mui/icons-material/Remove'
import ScienceIcon from '@mui/icons-material/Science'
import SubdirectoryArrowRightIcon from '@mui/icons-material/SubdirectoryArrowRight'
import TrendingUpIcon from '@mui/icons-material/TrendingUp'
import StarIcon from '@mui/icons-material/Star'
import { CATEGORY_LABELS, PLACE_LABELS, PRIORITY_HEX, PRIORITY_LABELS, formatDayTime, formatPoints } from '../lib/constants'
import { formatAge, isWaiting, issueAge, statusAge, statusLabel } from '../lib/issues'
import type { Issue, IssueIcon, IssuePlace, IssuePriority, IssueType, Profile, ProjectStatus } from '../lib/types'
import { useWorkspace } from '../workspace/WorkspaceProvider'
import { PersonAvatar } from './common'
import { useIssueHref } from './useIssueHref'

const ICONS: Record<IssueIcon, typeof BoltIcon> = {
  epic: BoltIcon,
  story: BookmarkIcon,
  task: CheckBoxIcon,
  bug: BugReportIcon,
  subtask: SubdirectoryArrowRightIcon,
  spike: ScienceIcon,
  improvement: TrendingUpIcon,
  feature: StarIcon,
}

export function TypeIcon({ type, size = 18, tooltip = true }: { type: IssueType | undefined; size?: number; tooltip?: boolean }) {
  const Icon = ICONS[type?.icon ?? 'task']
  const icon = (
    <Box
      component="span"
      aria-label={type?.name ?? 'Issue'}
      sx={{
        display: 'inline-grid',
        placeItems: 'center',
        width: size,
        height: size,
        borderRadius: 0.75,
        bgcolor: type?.color ?? '#4bade8',
        color: '#fff',
        flexShrink: 0,
      }}
    >
      <Icon sx={{ fontSize: size * 0.78 }} />
    </Box>
  )
  return tooltip ? <Tooltip title={type?.name ?? 'Issue'}>{icon}</Tooltip> : icon
}

const PRIORITY_ICONS: Record<IssuePriority, typeof RemoveIcon> = {
  highest: KeyboardDoubleArrowUpIcon,
  high: KeyboardArrowUpIcon,
  medium: RemoveIcon,
  low: KeyboardArrowDownIcon,
  lowest: KeyboardDoubleArrowDownIcon,
}

export function PriorityIcon({ priority, size = 20 }: { priority: IssuePriority; size?: number }) {
  const Icon = PRIORITY_ICONS[priority]
  return (
    <Tooltip title={`${PRIORITY_LABELS[priority]} priority`}>
      <Icon aria-label={`${PRIORITY_LABELS[priority]} priority`} sx={{ fontSize: size, color: PRIORITY_HEX[priority], flexShrink: 0 }} />
    </Tooltip>
  )
}

// Each category's tint, light and dark.
const LOZENGE = {
  todo: (t: Theme) => ({ bgcolor: 'grey.200', color: 'grey.800', ...t.applyStyles('dark', { bgcolor: 'grey.800', color: 'grey.300' }) }),
  in_progress: (t: Theme) => ({ bgcolor: '#e9f2ff', color: '#0055cc', ...t.applyStyles('dark', { bgcolor: '#09326c', color: '#cce0ff' }) }),
  done: (t: Theme) => ({ bgcolor: '#dcfff1', color: '#216e4e', ...t.applyStyles('dark', { bgcolor: '#164b35', color: '#baf3db' }) }),
}

const lozenge = {
  display: 'inline-block',
  px: 0.75,
  py: 0.125,
  borderRadius: 0.75,
  fontSize: 12,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.2,
  whiteSpace: 'nowrap',
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  verticalAlign: 'middle',
} as const

export function StatusLozenge({ status, sx }: { status: ProjectStatus | undefined; sx?: SxProps<Theme> }) {
  const category = status?.category ?? 'todo'
  return (
    <Tooltip title={CATEGORY_LABELS[category]}>
      <Box component="span" sx={[LOZENGE[category], lozenge, ...(Array.isArray(sx) ? sx : [sx])]}>
        {status?.name ?? '—'}
      </Box>
    </Tooltip>
  )
}

/** Where open work waits, in a status's place: outlined, as it isn't one. */
export function WaitingLozenge({ place }: { place: IssuePlace }) {
  return (
    <Tooltip title="Not planned yet, so it has no status">
      <Box component="span" sx={[lozenge, { color: 'text.secondary', boxShadow: (t) => `inset 0 0 0 1px ${t.palette.divider}` }]}>
        {PLACE_LABELS[place]}
      </Box>
    </Tooltip>
  )
}

/** An issue's status, or where it waits (Triage, the Worklog) until it has one. */
export function IssueStatus({ issue }: { issue: Pick<Issue, 'place' | 'status_id'> }) {
  const status = useWorkspace().statusById(issue.status_id)
  return isWaiting(issue, status) ? <WaitingLozenge place={issue.place} /> : <StatusLozenge status={status} />
}

type Aged = Pick<Issue, 'place' | 'status_id' | 'status_since' | 'active_since' | 'resolved_at'>

/** How old open work is, in words: in its status (or where it waits), and on the Board or in cycles. */
export function IssueAges({ issue }: { issue: Aged }) {
  const status = useWorkspace().statusById(issue.status_id)
  const inStatus = statusAge(issue)
  const age = issueAge(issue)
  if (inStatus === null) return null
  return (
    <Stack direction="row" data-ages sx={{ flexWrap: 'wrap', columnGap: 2, mt: 0.75, typography: 'caption', color: 'text.secondary' }}>
      <span title={`Since ${formatDayTime(issue.status_since)}`}>
        In {isWaiting(issue, status) ? statusLabel(issue, status) : 'this status'}: <strong>{formatAge(inStatus)}</strong>
      </span>
      {age !== null && (
        <span title={`On the Board or in a cycle since ${formatDayTime(issue.active_since!)}`}>Age: <strong>{formatAge(age)}</strong></span>
      )}
    </Stack>
  )
}

/** The same on a card or a row: the days in its status, both on hover. Nothing on its first day, or once done. */
export function AgeMark({ issue }: { issue: Aged }) {
  const status = useWorkspace().statusById(issue.status_id)
  const inStatus = statusAge(issue)
  const age = issueAge(issue)
  if (!inStatus) return null
  const words = `${formatAge(inStatus)} in ${statusLabel(issue, status)}${age === null ? '' : ` · Age: ${formatAge(age)}`}`
  return (
    <Tooltip title={words}>
      <Stack component="span" direction="row" data-age
        sx={{ alignItems: 'center', gap: 0.25, color: 'text.secondary', fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}>
        <ScheduleIcon sx={{ fontSize: 14 }} />{inStatus}d
      </Stack>
    </Tooltip>
  )
}

export function IssueKey({ issueKey, done, sx }: { issueKey: string; done?: boolean; sx?: SxProps<Theme> }) {
  const href = useIssueHref()
  return (
    <Typography
      component={Link}
      to={href(issueKey)}
      variant="body2"
      onClick={(e) => e.stopPropagation()}
      sx={[
        { color: 'text.secondary', fontWeight: 500, whiteSpace: 'nowrap', textDecoration: done ? 'line-through' : 'none',
          '&:hover': { textDecoration: 'underline' } },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {issueKey}
    </Typography>
  )
}

export function Points({ value }: { value: number | null }) {
  if (value === null || value === undefined) return null
  return (
    <Tooltip title="Effort">
      <Box
        component="span"
        aria-label={`${formatPoints(value)} effort`}
        sx={{ bgcolor: 'action.selected', color: 'text.secondary', borderRadius: 5, px: 0.875, fontSize: 12, fontWeight: 600, lineHeight: '20px' }}
      >
        {formatPoints(value)}
      </Box>
    </Tooltip>
  )
}

export function Labels({ labels, max = 3 }: { labels: string[]; max?: number }) {
  if (!labels.length) return null
  return (
    <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
      {labels.slice(0, max).map((l) => (
        <Chip key={l} label={l} size="small" variant="outlined" sx={{ height: 20, fontSize: 11 }} />
      ))}
      {labels.length > max && <Chip label={`+${labels.length - max}`} size="small" sx={{ height: 20, fontSize: 11 }} />}
    </Stack>
  )
}

export function ProjectAvatar({ project, size = 24 }: { project: { key: string; color: string }; size?: number }) {
  return (
    <Box
      aria-hidden
      sx={{
        width: size,
        height: size,
        borderRadius: 1,
        bgcolor: project.color,
        color: '#fff',
        display: 'grid',
        placeItems: 'center',
        fontSize: size * 0.42,
        fontWeight: 700,
        flexShrink: 0,
      }}
    >
      {project.key.slice(0, 2)}
    </Box>
  )
}

/** A flagged issue's mark: a red flag, its reason on hover. Nothing when not flagged. */
export function FlagMark({ issue, size = 18 }: { issue: Pick<Issue, 'flag_reason'>; size?: number }) {
  if (!issue.flag_reason) return null
  return (
    <Tooltip title={`Flagged: ${issue.flag_reason}`}>
      <FlagIcon data-flagged aria-label={`Flagged: ${issue.flag_reason}`} aria-hidden={false}
        sx={{ fontSize: size, color: 'error.main', flexShrink: 0 }} />
    </Tooltip>
  )
}

/** A few people as overlapped avatars, the rest as a +N. */
export function PeopleStack({ people, size = 22, max = 2 }: { people: Profile[]; size?: number; max?: number }) {
  // Room for the "+N" when not all fit.
  const shown = people.length > max ? people.slice(0, max - 1) : people
  const rest = people.length - shown.length
  const ring = { display: 'inline-flex', borderRadius: '50%', boxShadow: (t: Theme) => `0 0 0 1.5px ${t.palette.background.paper}`, '&:not(:first-of-type)': { ml: '-5px' } }
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center' }}>
      {shown.map((p) => <Box component="span" key={p.id} sx={ring}><PersonAvatar person={p} size={size} /></Box>)}
      {rest > 0 && (
        <Box component="span" sx={{ ...ring, alignItems: 'center', justifyContent: 'center', width: size, height: size,
          bgcolor: 'background.muted', color: 'text.secondary', fontSize: size * 0.45, fontWeight: 600 }}>
          +{rest}
        </Box>
      )}
    </Box>
  )
}

/** Who is on an issue: its assignees, smaller, then its owner (always last, so owners line up). Names on hover. */
export function IssuePeople({ issue, size = 22 }: { issue: Pick<Issue, 'assignee_id' | 'coassignee_ids'>; size?: number }) {
  const { profileById } = useWorkspace()
  const owner = profileById(issue.assignee_id)
  const others = issue.coassignee_ids.map((id) => profileById(id)).filter((p): p is Profile => !!p)
  const ownerText = owner ? `Owner: ${owner.full_name}` : 'No owner'
  const othersText = others.length ? `Assignees: ${others.map((p) => p.full_name).join(', ')}` : ''
  return (
    <Tooltip title={<>{ownerText}{othersText && <><br />{othersText}</>}</>}>
      <Box component="span" role="img" aria-label={[ownerText, othersText].filter(Boolean).join('. ')} data-people
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
        {others.length > 0 && <PeopleStack people={others} size={size - 4} />}
        <PersonAvatar person={owner} size={size} none="No owner" />
      </Box>
    </Tooltip>
  )
}
