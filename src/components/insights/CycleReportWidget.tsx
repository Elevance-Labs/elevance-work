// A finished cycle: what it completed, what it didn't, and what joined or
// left part-way. The latest closed cycle by default.
import { useState } from 'react'
import { Box, MenuItem, Paper, TextField, Typography } from '@mui/material'
import { supabase } from '../../lib/supabase'
import { formatDateRange } from '../../lib/constants'
import { ISSUE_COLUMNS } from '../../lib/issues'
import { fetchAll, fetchByIds } from '../../lib/paging'
import { cycleReport } from '../../lib/reports'
import type { Issue, CycleIssue } from '../../lib/types'
import { useProjectMeta } from '../../workspace/useProjectMeta'
import { WorklogRow } from '../IssueCard'
import type { WidgetProps } from './WidgetFrame'
import { WidgetLoading } from './WidgetFrame'
import { LoadError, Quiet } from './parts'
import { must, useWidgetQuery } from './useWidgetQuery'

export default function CycleReportWidget({ project, header }: WidgetProps) {
  const meta = useProjectMeta(project.id)
  const [chosen, setChosen] = useState('')
  const closed = (meta?.cycles ?? []).filter((s) => s.state === 'past')
    .sort((a, b) => (a.completed_at ?? '').localeCompare(b.completed_at ?? ''))
  const cycle = closed.find((s) => s.id === chosen) ?? closed.at(-1)

  const q = useWidgetQuery(cycle ? `${project.id}:cycle_report:${cycle.id}` : null, async () => {
    const rows = must(await fetchAll<CycleIssue>((f, t) =>
      supabase.from('cycle_issues').select('*').eq('cycle_id', cycle!.id).order('issue_id').range(f, t)))
    const issues = rows.length
      ? must(await fetchByIds<Issue>(rows.map((r) => r.issue_id), (ids, f, t) =>
        supabase.from('issues').select(ISSUE_COLUMNS).in('id', ids).order('id').range(f, t)))
      : []
    return { rows, issues }
  })

  if (!meta) return <>{header()}<WidgetLoading /></>
  if (!cycle) return <>{header()}<Quiet>The report is written when a cycle is completed.</Quiet></>
  const picker = closed.length > 1 && (
    <TextField select size="small" value={cycle.id} onChange={(e) => setChosen(e.target.value)} sx={{ minWidth: 150 }}
      slotProps={{ htmlInput: { 'aria-label': 'Cycle' } }}>
      {[...closed].reverse().map((s) => <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>)}
    </TextField>
  )
  if (q.error) return <>{header(picker)}<LoadError message={q.error} onRetry={q.retry} /></>
  if (q.loading) return <>{header(picker)}<WidgetLoading /></>

  const r = cycleReport(cycle.id, q.data!.rows)
  const byId = new Map(q.data!.issues.map((i) => [i.id, i]))
  const list = (title: string, ids: string[]) => (
    <Box sx={{ mb: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>{title} ({ids.length})</Typography>
      <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
        {ids.map((id) => byId.get(id)).filter((i): i is Issue => !!i).map((i) => <WorklogRow key={i.id} issue={i} moves={[]} draggable={false} />)}
        {!ids.length && <Typography variant="body2" sx={{ color: 'text.secondary', p: 1.5 }}>None.</Typography>}
      </Paper>
    </Box>
  )
  return (
    <>
      {header(picker)}
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
        {cycle.name} · {formatDateRange(cycle.start_date, cycle.end_date)}{cycle.goal ? ` · ${cycle.goal}` : ''}
      </Typography>
      {list('Completed', r.completed)}
      {list('Not completed', r.notCompleted)}
      {list('Added after the cycle started', r.added)}
      {list('Removed before it ended', r.removed)}
    </>
  )
}
