// The issue list: what a filter finds, across every project you can see. The
// filter, sort, grouping and columns all live in the URL, so a list is a
// link to share; a saved filter keeps the lot by name (issuelist/SavedFilters)
// and any of them can be pinned to the navigation, under Issues.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Box, Button, IconButton, Paper, Stack, TextField, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import SearchIcon from '@mui/icons-material/Search'
import { useMe } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/constants'
import { ISSUE_COLUMNS, issueAge, statusAge } from '../lib/issues'
import {
  EMPTY_FILTER,
  applyFilter,
  customId,
  filterFromSearch,
  filterToSearch,
  isEmptyFilter,
  issuesToCsv,
  type IssueFilter,
  type IssueQuery,
} from '../lib/filters'
import { COLUMN_LABELS, canGroup, columnText, shownColumns } from '../lib/issueList'
import type { Field, ListedIssue } from '../lib/types'
import { useWorkspace } from '../workspace/WorkspaceProvider'
import { useIssueChanges } from '../workspace/issueEvents'
import { EmptyState, Loading } from './common'
import FilterBar, { type SetFilter } from './issuelist/FilterBar'
import IssueTable from './issuelist/IssueTable'
import SavedFilters from './issuelist/SavedFilters'
import ViewControls from './issuelist/ViewControls'
import { useDraft } from './issuelist/useDraft'
import { useListData } from './issuelist/useListData'

const PAGE = 100
// A grouped list needs every issue to count its groups: this many at most,
// read a full response (PostgREST's 1000 rows) at a time.
const GROUPED_MAX = 3000
const RESPONSE = 1000

const NO_FIELDS: Field[] = []

interface Found {
  rows: ListedIssue[]
  // Read to be grouped (all of them, not a page).
  grouped: boolean
  count: number
}

export default function IssueSearch() {
  const me = useMe()
  const { statuses, currentCycles, upcomingCycles, issueTypes } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const filter = useMemo(() => filterFromSearch(params), [params])
  const theme = useTheme()
  const wide = useMediaQuery(theme.breakpoints.up('md'))
  const [found, setFound] = useState<Found | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const [error, setError] = useState<string | null>(null)
  const rows = found?.rows ?? null

  const showParents = filter.columns.includes('parent')
  const parentIds = useMemo(() => [
    ...filter.parents,
    ...(showParents ? (rows ?? []).flatMap((i) => i.parent_id ?? []) : []),
  ], [filter.parents, showParents, rows])
  const { ready, error: dataError, look } = useListData(parentIds)

  // Clicks can come faster than the router commits an address, so each
  // change starts from the last one asked for, not the last one shown.
  const latest = useRef(params)
  useEffect(() => {
    latest.current = params
  }, [params])
  const go = useCallback((next: URLSearchParams) => {
    latest.current = next
    setLimit(PAGE)
    setParams(next, { replace: true })
  }, [setParams])
  const setFilter = useCallback<SetFilter>((next) => {
    const now = filterFromSearch(latest.current)
    go(filterToSearch({ ...now, ...next(now) }, latest.current))
  }, [go])
  const [text, setText] = useDraft(filter.text, (v) => setFilter(() => ({ text: v })))
  // The address changed under the search box (a saved filter, Back).
  const [seen, setSeen] = useState(filter.text)
  if (seen !== filter.text) {
    setSeen(filter.text)
    setText(filter.text)
  }

  // Which columns and grouping are asked for doesn't change what's found,
  // except that grouping reads it all.
  const grouped = canGroup(filter.group, look.fields)
  const what = filterToSearch({ ...filter, group: '', columns: [] }).toString()
  // A custom field's filter can't be read before the fields are.
  const waiting = !ready && (Object.keys(filter.custom).length > 0 || !!customId(filter.group))
  const filterFields = useMemo(() => (Object.keys(filter.custom).length ? [...look.fields.values()] : NO_FIELDS), [filter.custom, look.fields])
  const request = useRef(0)
  const search = useCallback(async () => {
    if (waiting) return
    const mine = ++request.current
    const wanted = grouped ? GROUPED_MAX : limit
    const all: ListedIssue[] = []
    let count = 0
    for (let from = 0; from < wanted; from += RESPONSE) {
      const query = applyFilter(
        supabase.from('issues').select(`${ISSUE_COLUMNS}, epic_id`, { count: 'exact' }) as unknown as IssueQuery,
        filterFromSearch(new URLSearchParams(what)),
        {
          me: me.id, statuses, currentCycleIds: currentCycles.map((c) => c.id), upcomingCycleIds: upcomingCycles.map((c) => c.id),
          epicTypeIds: issueTypes.filter((t) => t.level === 'epic').map((t) => t.id), fields: filterFields,
        },
        // Ties settled by id, so pages neither overlap nor skip.
      ).order('id')
      const { data, error: e, count: total } = await query.range(from, Math.min(from + RESPONSE, wanted) - 1)
      // A later search has taken over.
      if (mine !== request.current) return
      if (e) {
        setError(errorMessage(e))
        setFound({ rows: [], count: 0, grouped })
        return
      }
      const got = (data ?? []) as ListedIssue[]
      all.push(...got)
      count = total ?? all.length
      if (all.length >= count || !got.length) break
    }
    setError(null)
    setFound({ rows: all, count, grouped })
  }, [what, grouped, limit, waiting, me.id, statuses, currentCycles, upcomingCycles, issueTypes, filterFields])

  useEffect(() => {
    search()
  }, [search])
  useIssueChanges(() => search())

  const oneProject = filter.projects.length === 1
  const columns = useMemo(() => shownColumns(filter.columns, oneProject, look.fields), [filter.columns, oneProject, look.fields])
  const labels = useMemo(() => [...new Set((rows ?? []).flatMap((i) => i.labels))].sort(), [rows])
  const empty = isEmptyFilter(filter)

  // Every built-in column, and the custom fields shown.
  function exportCsv() {
    if (!rows) return
    const extra = columns.filter((c) => customId(c))
    const day = (v: string | null) => v?.slice(0, 10) ?? null
    const csv = issuesToCsv(rows.map((i) => {
      const builtIn = {
        Key: i.key,
        Summary: i.title,
        Type: look.typeById(i.type_id)?.name ?? '',
        ...Object.fromEntries(Object.entries(COLUMN_LABELS).map(([c, label]) => [label, columnText(c, i, look)])),
        [COLUMN_LABELS.statusAge]: statusAge(i),
        [COLUMN_LABELS.age]: issueAge(i),
        Effort: i.story_points,
        Start: i.start_date,
        Due: i.due_date,
        Created: day(i.created_at),
        Updated: day(i.updated_at),
        Resolved: day(i.resolved_at),
      }
      // A custom field may share a built-in column's name (Effort).
      return {
        ...builtIn,
        ...Object.fromEntries(extra.map((c) => {
          const f = look.fields.get(customId(c)!)!
          return [Object.hasOwn(builtIn, f.name) ? `${f.name} (custom)` : f.name, columnText(c, i, look)]
        })),
      }
    }))
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `issues-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  function openSaved(id: string | null, view?: IssueFilter) {
    const next = view ? filterToSearch(view, latest.current) : new URLSearchParams(latest.current)
    if (id) next.set('saved', id)
    else next.delete('saved')
    go(next)
  }

  function clear() {
    const { sort, group, columns: shown } = filterFromSearch(latest.current)
    const next = filterToSearch({ ...EMPTY_FILTER, sort, group, columns: shown }, latest.current)
    next.delete('saved')
    go(next)
  }

  const row = { flexWrap: 'wrap', gap: 1, alignItems: 'center' } as const
  return (
    <Box>
      <Stack direction="row" sx={{ ...row, mb: 1.25 }}>
        <TextField placeholder="Search issues" value={text} onChange={(e) => setText(e.target.value)}
          slotProps={{ htmlInput: { 'aria-label': 'Search text' }, input: { startAdornment: <SearchIcon fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} /> } }}
          sx={{ width: { xs: '100%', sm: 220 }, bgcolor: 'background.paper' }} />
        <FilterBar filter={filter} setFilter={setFilter} look={look} ready={ready} labels={labels}>
          {!empty && <Button size="small" onClick={clear} sx={{ height: 34 }}>Clear</Button>}
        </FilterBar>
      </Stack>
      <Stack direction="row" sx={{ ...row, mb: 2 }}>
        <SavedFilters filter={filter} savedId={params.get('saved')} onOpen={openSaved} />
        <Box sx={{ flexGrow: 1 }} />
        <ViewControls filter={filter} setFilter={setFilter} look={look} />
        <Tooltip title="Download as CSV">
          <span><IconButton size="small" aria-label="Download as CSV" onClick={exportCsv} disabled={!rows?.length}><DownloadIcon /></IconButton></span>
        </Tooltip>
      </Stack>
      {(error ?? dataError) && <Alert severity="error" sx={{ mb: 2 }}>{error ?? dataError}</Alert>}
      {rows === null || waiting || (grouped && !(ready && found?.grouped)) ? (
        <Loading />
      ) : !rows.length ? (
        <Paper variant="outlined"><EmptyState title="No issues match">Try fewer filters, or different words.</EmptyState></Paper>
      ) : (
        <IssueTable issues={rows} columns={columns} group={grouped ? filter.group : ''} look={look} wide={wide} />
      )}
      {found && found.rows.length > 0 && (
        <Stack direction="row" spacing={2} sx={{ mt: 1.5, alignItems: 'center' }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {found.rows.length < found.count
              ? grouped ? `Grouping the first ${found.rows.length} of ${found.count} issues; narrow the filter to group them all` : `Showing ${found.rows.length} of ${found.count}`
              : `${found.count} issue${found.count === 1 ? '' : 's'}`}
          </Typography>
          {!grouped && found.rows.length < found.count && <Button onClick={() => setLimit((l) => l + PAGE)}>Show more</Button>}
        </Stack>
      )}
    </Box>
  )
}
