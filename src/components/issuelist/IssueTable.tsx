// The issues a filter found: a table with the chosen columns, each showing
// its own field and nothing else (cards on a small screen, with whatever was chosen beyond the usual on a last line),
// in groups that fold away when it's grouped.
import { Fragment, memo, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Box, Button, ButtonBase, Link as MuiLink, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { formatDate, formatPoints, timeAgo, todayIso } from '../../lib/constants'
import { DEFAULT_COLUMNS, columnLabel, columnText, groupIssues, type BuiltInColumn, type IssueGroup, type IssueName, type ListLookups } from '../../lib/issueList'
import { customId } from '../../lib/filters'
import type { ListedIssue, Profile } from '../../lib/types'
import { PersonAvatar, PersonName } from '../common'
import { FlagMark, IssueKey, IssueStatus, Labels, PeopleStack, PriorityIcon, TypeIcon } from '../IssueBits'
import { flaggedSx } from '../issue/flagging'
import { useIssueHref } from '../useIssueHref'

// How many of a group's issues are drawn before "Show all".
const GROUP_SHOWN = 50
const NO_KEYS: string[] = []
const ALIGN: Record<string, 'center' | 'right'> = { priority: 'center', points: 'right' }

function NamedIssue({ issue }: { issue: IssueName | undefined }) {
  const href = useIssueHref()
  if (!issue) return <>—</>
  return (
    <MuiLink component={Link} to={href(issue.key)} variant="body2" color="inherit" underline="hover" noWrap title={`${issue.key} ${issue.title}`}
      sx={{ display: 'block', maxWidth: 200 }}>
      {issue.title}
    </MuiLink>
  )
}

function Cell({ column, issue: i, look, today }: { column: string; issue: ListedIssue; look: ListLookups; today: string }) {
  const field = look.fields.get(customId(column) ?? '')
  const words = columnText(column, i, look)
  if (field?.kind === 'user') return words ? <PersonName person={look.profileById(i.custom[field.id] as string)} /> : <>—</>
  if (field?.kind === 'url' && words) {
    return <MuiLink href={words} target="_blank" rel="noopener noreferrer" variant="body2" noWrap sx={{ display: 'block', maxWidth: 200 }}>{words}</MuiLink>
  }
  switch (column as BuiltInColumn) {
    case 'status': return <IssueStatus issue={i} />
    case 'assignee': return <PersonName person={look.profileById(i.assignee_id)} none="No owner" />
    case 'coassignees': {
      const people = i.coassignee_ids.map((id) => look.profileById(id)).filter((p): p is Profile => !!p)
      if (people.length < 2) return people.length ? <PersonName person={people[0]} /> : <>—</>
      return (
        <Tooltip title={words}>
          <Box component="span" role="img" aria-label={words} sx={{ display: 'inline-flex' }}><PeopleStack people={people} size={24} max={4} /></Box>
        </Tooltip>
      )
    }
    case 'reporter': return i.reporter_id ? <PersonName person={look.profileById(i.reporter_id)} /> : <>—</>
    case 'priority': return <PriorityIcon priority={i.priority} />
    case 'points': return <>{formatPoints(i.story_points)}</>
    case 'epic': return <NamedIssue issue={look.epics.get(i.epic_id ?? '')} />
    case 'parent': return <NamedIssue issue={look.parents.get(i.parent_id ?? '')} />
    case 'labels': return i.labels.length ? <Labels labels={i.labels} /> : <>—</>
    case 'flag':
      return i.flag_reason ? (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <FlagMark issue={i} size={16} />
          <Typography variant="body2" noWrap sx={{ maxWidth: 200 }}>{words}</Typography>
        </Stack>
      ) : <>—</>
    case 'due':
      return <Box component="span" sx={{ whiteSpace: 'nowrap', color: i.due_date && !i.resolved_at && i.due_date < today ? 'error.main' : undefined }}>
        {i.due_date ? formatDate(i.due_date, false) : '—'}
      </Box>
    case 'updated': return <Box component="span" sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>{timeAgo(i.updated_at)}</Box>
    default: return <Typography variant="body2" noWrap title={words} sx={{ maxWidth: 220 }}>{words || '—'}</Typography>
  }
}

interface Props {
  issues: ListedIssue[]
  columns: string[]
  // '' for a plain list.
  group: string
  look: ListLookups
  wide: boolean
}

function IssueTable({ issues, columns, group, look, wide }: Props) {
  const href = useIssueHref()
  const today = todayIso()
  const groups = useMemo<IssueGroup[] | null>(() => (group ? groupIssues(issues, group, look) : null), [issues, group, look])
  // What was folded or shown in full, for the grouping it was done in.
  const [touched, setTouched] = useState<{ group: string; folded: string[]; full: string[] }>({ group, folded: [], full: [] })
  const folded = touched.group === group ? touched.folded : NO_KEYS
  const full = touched.group === group ? touched.full : NO_KEYS
  const toggle = (what: 'folded' | 'full', key: string) => {
    const now = { folded, full }[what]
    setTouched({ group, folded, full, [what]: now.includes(key) ? now.filter((k) => k !== key) : [...now, key] })
  }

  const heading = (g: IssueGroup) => {
    const open = !folded.includes(g.key)
    return (
      <ButtonBase onClick={() => toggle('folded', g.key)} aria-expanded={open} data-group={g.label}
        sx={{ width: '100%', justifyContent: 'flex-start', gap: 1, py: 0.75, px: 1, borderRadius: 1, minWidth: 0 }}>
        {open ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
        <Typography variant="subtitle2" noWrap sx={{ minWidth: 0 }}>{g.label}</Typography>
        <Typography variant="body2" noWrap sx={{ color: 'text.secondary', flexShrink: 0 }}>
          {g.issues.length} issue{g.issues.length === 1 ? '' : 's'}{g.points > 0 ? ` · ${formatPoints(g.points)} effort` : ''}
        </Typography>
      </ButtonBase>
    )
  }
  const inGroup = (g: IssueGroup) => (folded.includes(g.key) ? [] : full.includes(g.key) ? g.issues : g.issues.slice(0, GROUP_SHOWN))
  const rest = (g: IssueGroup) => !folded.includes(g.key) && !full.includes(g.key) && g.issues.length > GROUP_SHOWN && (
    <Button size="small" onClick={() => toggle('full', g.key)}>Show all {g.issues.length}</Button>
  )

  if (!wide) {
    const extra = columns.filter((c) => !(DEFAULT_COLUMNS as string[]).includes(c) && c !== 'flag')
    const card = (i: ListedIssue) => {
      const more = extra.map((c) => [columnLabel(c, look.fields), columnText(c, i, look)]).filter(([, v]) => v)
      return (
        <Paper key={i.id} variant="outlined" component={Link} to={href(i.key)} data-issue={i.key}
          sx={[{ p: 1.5, display: 'block', textDecoration: 'none', color: 'inherit' }, flaggedSx(i), !!i.flag_reason && { borderColor: 'warning.main' }]}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
            <TypeIcon type={look.typeById(i.type_id)} />
            <Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 500 }}>{i.key}</Typography>
            <FlagMark issue={i} />
            <Box sx={{ flexGrow: 1 }} />
            {columns.includes('priority') && <PriorityIcon priority={i.priority} />}
            {columns.includes('assignee') && <PersonAvatar person={look.profileById(i.assignee_id)} size={22} none="No owner" />}
          </Stack>
          <Typography variant="body2" sx={{ mb: 0.75 }}>{i.title}</Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            {columns.includes('status') && <IssueStatus issue={i} />}
            {columns.includes('project') && <Typography variant="caption" sx={{ color: 'text.secondary' }}>{look.projectById(i.project_id)?.name}</Typography>}
          </Stack>
          {more.length > 0 && (
            <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.5, overflowWrap: 'anywhere' }}>
              {more.map(([label, v]) => `${label}: ${v}`).join(' · ')}
            </Typography>
          )}
        </Paper>
      )
    }
    return (
      <Stack spacing={1}>
        {groups ? groups.map((g) => (
          <Fragment key={g.key}>
            {heading(g)}
            {inGroup(g).map(card)}
            {rest(g)}
          </Fragment>
        )) : issues.map(card)}
      </Stack>
    )
  }

  const row = (i: ListedIssue) => (
    <TableRow key={i.id} hover data-issue={i.key} sx={[flaggedSx(i)]}>
      <TableCell><TypeIcon type={look.typeById(i.type_id)} /></TableCell>
      <TableCell><IssueKey issueKey={i.key} done={!!i.resolved_at} /></TableCell>
      <TableCell sx={{ maxWidth: 420, minWidth: 200 }}>
        <Typography component={Link} to={href(i.key)} variant="body2" sx={{ color: 'text.primary', textDecoration: 'none', display: 'block',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', '&:hover': { textDecoration: 'underline' } }}>
          {i.title}
        </Typography>
      </TableCell>
      {columns.map((c) => <TableCell key={c} align={ALIGN[c]}><Cell column={c} issue={i} look={look} today={today} /></TableCell>)}
    </TableRow>
  )
  const span = columns.length + 3
  return (
    <TableContainer component={Paper} variant="outlined">
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 32 }} />
            <TableCell>Key</TableCell>
            <TableCell>Summary</TableCell>
            {columns.map((c) => <TableCell key={c} align={ALIGN[c]} sx={{ whiteSpace: 'nowrap' }}>{columnLabel(c, look.fields)}</TableCell>)}
          </TableRow>
        </TableHead>
        {groups ? groups.map((g) => (
          <TableBody key={g.key}>
            <TableRow><TableCell colSpan={span} sx={{ p: 0, bgcolor: 'background.subtle' }}>{heading(g)}</TableCell></TableRow>
            {inGroup(g).map(row)}
            {rest(g) && <TableRow><TableCell colSpan={span}>{rest(g)}</TableCell></TableRow>}
          </TableBody>
        )) : <TableBody>{issues.map(row)}</TableBody>}
      </Table>
    </TableContainer>
  )
}

export default memo(IssueTable)
