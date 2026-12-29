// A project's Development: the pull requests, branches and commits on GitHub
// that name its issues, each beside them. Open pull requests first, then the
// finished ones, the branches with no pull request yet, and the latest
// commits. Only read here: the `github` Edge Function records them.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Box, Button, Link as MuiLink, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material'
import MergeIcon from '@mui/icons-material/Merge'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/constants'
import { devEntries, devSections, matchesDev, type DevEntry, type DevIssue, type DevLinkWithIssue } from '../../lib/devLinks'
import { fetchAll } from '../../lib/paging'
import { useIssueChanges } from '../../workspace/issueEvents'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { DevLinkRow, LinkingHelp } from '../../components/DevLinkBits'
import { EmptyState, Loading } from '../../components/common'
import { IssueStatus, TypeIcon } from '../../components/IssueBits'
import { useDraft } from '../../components/issuelist/useDraft'
import { stickyHead } from '../../components/layoutContext'
import { useIssueHref } from '../../components/useIssueHref'
import { useProject } from './projectContext'

const COLUMNS = '*, issue:issues!inner(id, key, title, project_id, type_id, place, status_id)'
// Commits only pile up: the latest are read. A section shows this many until asked for the rest.
const COMMITS = 100
const SHOWN = 10

function IssueRef({ issue }: { issue: DevIssue }) {
  const { typeById } = useWorkspace()
  const href = useIssueHref()
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      <MuiLink component={Link} to={href(issue.key)} title={issue.title} underline="hover" color="inherit" data-issue={issue.key}
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, typography: 'body2', fontWeight: 500, whiteSpace: 'nowrap' }}>
        <TypeIcon type={typeById(issue.type_id)} size={16} />
        {issue.key}
      </MuiLink>
      <IssueStatus issue={issue} />
    </Stack>
  )
}

function DevSection({ title, entries }: { title: string; entries: DevEntry[] }) {
  const [all, setAll] = useState(false)
  if (!entries.length) return null
  return (
    <Paper variant="outlined" component="section" aria-label={title} data-dev-section={title} sx={{ overflow: 'clip' }}>
      <Stack direction="row" spacing={1} sx={{ ...stickyHead, px: 2, py: 1, alignItems: 'center', bgcolor: 'background.muted', borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="subtitle2" component="h2">{title}</Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>{entries.length}</Typography>
      </Stack>
      {(all ? entries : entries.slice(0, SHOWN)).map((e, n) => (
        <Box key={e.id} sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { sm: 'center' }, columnGap: 3, rowGap: 0.75,
          px: 2, py: 1.25, borderTop: n ? 1 : 0, borderColor: 'divider' }}>
          <Box sx={{ minWidth: 0, flexGrow: 1 }}><DevLinkRow link={e} /></Box>
          {/* On a phone, beneath it and in line with its title. */}
          <Stack sx={{ gap: 0.5, flexShrink: 0, width: { sm: 200 }, pl: { xs: 3.75, sm: 0 } }}>
            {e.issues.map((i) => <IssueRef key={i.id} issue={i} />)}
          </Stack>
        </Box>
      ))}
      {!all && entries.length > SHOWN && (
        <Button size="small" onClick={() => setAll(true)} sx={{ mx: 1, my: 0.5 }}>Show all {entries.length}</Button>
      )}
    </Paper>
  )
}

export default function Development() {
  const { project } = useProject()
  const [params, setParams] = useSearchParams()
  const [entries, setEntries] = useState<DevEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const mine = () => supabase.from('issue_dev_links').select(COLUMNS).eq('issue.project_id', project.id)
    const [rest, commits] = await Promise.all([
      fetchAll<DevLinkWithIssue>((from, to) => mine().in('kind', ['pull_request', 'branch']).order('id').range(from, to)),
      mine().eq('kind', 'commit').order('happened_at', { ascending: false }).limit(COMMITS),
    ])
    const failed = rest.error ?? commits.error
    if (failed) return setError(errorMessage(failed))
    setError(null)
    setEntries(devEntries([...(rest.data ?? []), ...((commits.data ?? []) as unknown as DevLinkWithIssue[])]))
  }, [project.id])
  useEffect(() => {
    load()
  }, [load])
  useIssueChanges(() => load())

  const filter = { q: params.get('q') ?? '', repo: params.get('repo') ?? '', author: params.get('author') ?? '' }
  const set = (key: keyof typeof filter, value: string) =>
    setParams((now) => {
      const next = new URLSearchParams(now)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    }, { replace: true })
  const [q, setQ] = useDraft(filter.q, (v) => set('q', v))

  const choices = useMemo(() => {
    const sorted = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b))
    return { repo: sorted((entries ?? []).map((e) => e.repo)), author: sorted((entries ?? []).map((e) => e.author)) }
  }, [entries])

  if (error && !entries) return <Alert severity="error">{error}</Alert>
  if (!entries) return <Loading />
  if (!entries.length) {
    return (
      <Paper variant="outlined">
        <EmptyState icon={<MergeIcon />} title="No pull requests, branches or commits yet">
          <Box sx={{ maxWidth: 420, mx: 'auto', textAlign: 'left', mt: 1 }}>
            <LinkingHelp issueKey={`${project.key}-12`} title="Fix the footer links" />
            <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: 1.5 }}>
              Pushed something and it isn’t here? GitHub may not be connected: ask a workspace admin to check its webhook.
              Only what happens after it’s connected is recorded.
            </Typography>
          </Box>
        </EmptyState>
      </Paper>
    )
  }

  const { open, finished, branches, commits } = devSections(entries)
  const shown = (list: DevEntry[]) => list.filter((e) => matchesDev(e, filter))
  const sections: [string, DevEntry[]][] = [
    ['Open pull requests', shown(open)],
    ['Merged and closed', shown(finished)],
    ['Branches without a pull request', shown(branches)],
    ['Latest commits', shown(commits)],
  ]
  const select = (key: 'repo' | 'author', label: string) => (choices[key].length > 1 || filter[key]) && (
    <TextField select label={label} value={filter[key]} onChange={(e) => set(key, e.target.value)}
      sx={{ minWidth: 150, flexGrow: { xs: 1, sm: 0 }, bgcolor: 'background.paper' }}
      slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      <MenuItem value="">All</MenuItem>
      {[...new Set([...choices[key], ...(filter[key] ? [filter[key]] : [])])].map((v) => <MenuItem key={v} value={v}>{v}</MenuItem>)}
    </TextField>
  )
  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextField placeholder="Filter by title, branch or issue" value={q} onChange={(e) => setQ(e.target.value)}
          slotProps={{ htmlInput: { 'aria-label': 'Filter development' } }} sx={{ width: { xs: '100%', sm: 280 }, bgcolor: 'background.paper' }} />
        {select('repo', 'Repository')}
        {select('author', 'Author')}
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      {sections.map(([title, list]) => <DevSection key={title} title={title} entries={list} />)}
      {sections.every(([, list]) => !list.length) && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>Nothing matches these filters.</Typography>
      )}
    </Stack>
  )
}
