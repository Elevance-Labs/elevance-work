// Cycles (as Linear's): back to back, each as long as Settings says, made and
// ended by the database (cycles_sync) — nobody creates one. The bar shows the
// cycle in view (the current one by default) with its dates, goal and
// progress; on its right a select picks another (the upcoming one being
// planned, or a past one: `?cycle=<number>`). Its issues show as a list
// grouped by status (the default; the switch beside Group by, `?view=`,
// remembered in this browser) or in the board's columns. Admins and managers push work in from the worklog;
// open work rolls into the next cycle when one ends.
import { useCallback, useState } from 'react'
import { Box, Chip, IconButton, MenuItem, Paper, Stack, TextField, Tooltip, Typography } from '@mui/material'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import { supabase } from '../../lib/supabase'
import { can } from '../../lib/permissions'
import { CATEGORY_HEX, CATEGORY_LABELS, CYCLE_STATE_LABELS, daysBetween, errorMessage, formatDateRange, formatPoints, todayIso } from '../../lib/constants'
import { categoryOf, sumPoints } from '../../lib/issues'
import { currentCycle, cycleDaysLeft, pastCycles, upcomingCycle } from '../../lib/cycles'
import type { Cycle, Issue, StatusCategory } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { invalidateProjectMeta, useProjectMeta } from '../../workspace/useProjectMeta'
import { EmptyState, FormDialog, Loading } from '../../components/common'
import IssueBoard, { type BoardLayout } from '../../components/board/IssueBoard'
import { useAddress, withParam } from '../../components/useAddress'
import { useProject } from './projectContext'

// List or board, remembered in this browser.
const VIEW_KEY = 'elevance.work.cycle-view'
function readView(): BoardLayout {
  try {
    return window.localStorage.getItem(VIEW_KEY) === 'board' ? 'board' : 'list'
  } catch {
    return 'list'
  }
}
function writeView(view: BoardLayout) {
  try {
    window.localStorage.setItem(VIEW_KEY, view)
  } catch {
    // Storage can be refused (private windows); the choice then lasts the visit.
  }
}

/** When a cycle is, in words: "5 days left", "starts in 3 days", "ended". */
function when(cycle: Cycle, today: string) {
  if (cycle.state === 'past') return 'Ended'
  if (cycle.state === 'upcoming') {
    const days = daysBetween(today, cycle.start_date)
    return days <= 0 ? 'Starts today' : `Starts in ${days} day${days === 1 ? '' : 's'}`
  }
  const left = cycleDaysLeft(cycle, today)
  return left <= 1 ? 'Last day' : `${left} days left`
}

// Done first, then in progress, then still to do: green, blue, gray.
const SEGMENTS: StatusCategory[] = ['done', 'in_progress', 'todo']

/** A cycle's issues by status category, as one bar of three colours. */
function CategoryBar({ counts }: { counts: Record<StatusCategory, number> }) {
  const words = SEGMENTS.map((c) => `${counts[c]} ${CATEGORY_LABELS[c].toLowerCase()}`).join(', ')
  return (
    <Box role="img" aria-label={words} sx={{ display: 'flex', gap: '2px', flexGrow: 1, maxWidth: 360, height: 6, borderRadius: 3, overflow: 'hidden' }}>
      {SEGMENTS.filter((c) => counts[c] > 0).map((c) => (
        <Tooltip key={c} title={`${CATEGORY_LABELS[c]}: ${counts[c]}`}>
          <Box data-segment={c} sx={{ flexBasis: 0, bgcolor: CATEGORY_HEX[c], minWidth: 4 }} style={{ flexGrow: counts[c] }} />
        </Tooltip>
      ))}
    </Box>
  )
}

function CycleBar({ cycle, cycles, issues, onPick, onEdit }: {
  cycle: Cycle
  cycles: Cycle[]
  issues: Issue[] | null
  onPick: (cycle: Cycle) => void
  onEdit?: () => void
}) {
  const { project } = useProject()
  const { statusesOf } = useWorkspace()
  const statuses = statusesOf(project.id)
  const done = (issues ?? []).filter((i) => categoryOf(i, statuses) === 'done')
  const counts: Record<StatusCategory, number> = { todo: 0, in_progress: 0, done: 0 }
  for (const i of issues ?? []) counts[categoryOf(i, statuses)]++
  const total = issues?.length ?? 0
  const points = sumPoints(issues ?? [])
  // Upcoming, current, then the past ones, latest first.
  const choices = [upcomingCycle(cycles), currentCycle(cycles), ...pastCycles(cycles)].filter((c): c is Cycle => !!c)
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }} data-cycle={cycle.name}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <Typography variant="h6" component="h2">{cycle.name}</Typography>
        <Chip size="small" label={CYCLE_STATE_LABELS[cycle.state]}
          color={cycle.state === 'current' ? 'primary' : 'default'} variant={cycle.state === 'current' ? 'filled' : 'outlined'} />
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {formatDateRange(cycle.start_date, cycle.end_date)} · {when(cycle, todayIso())}
        </Typography>
        {onEdit && (
          <Tooltip title="Name this cycle and set its goal">
            <IconButton size="small" aria-label={`Edit ${cycle.name}`} onClick={onEdit}><EditOutlinedIcon fontSize="small" /></IconButton>
          </Tooltip>
        )}
        <Box sx={{ flexGrow: 1 }} />
        <TextField select size="small" label="Cycle" value={cycle.id} sx={{ minWidth: 160 }}
          onChange={(e) => {
            const c = choices.find((x) => x.id === e.target.value)
            if (c) onPick(c)
          }}
          slotProps={{ select: { renderValue: () => cycle.name } }}>
          {choices.map((c) => (
            <MenuItem key={c.id} value={c.id} sx={{ display: 'block' }}>
              <Typography variant="body2">{c.name}</Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {c.state === 'past' ? formatDateRange(c.start_date, c.end_date) : CYCLE_STATE_LABELS[c.state]}
              </Typography>
            </MenuItem>
          ))}
        </TextField>
      </Stack>
      {cycle.goal && <Typography variant="body2" sx={{ mt: 0.5 }}>{cycle.goal}</Typography>}
      {issues && total > 0 && (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mt: 1.5 }}>
          <CategoryBar counts={counts} />
          <Typography variant="caption" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>
            {done.length} of {total} done{counts.in_progress ? ` · ${counts.in_progress} in progress` : ''}{points ? ` · ${formatPoints(sumPoints(done))} of ${formatPoints(points)} effort` : ''}
          </Typography>
        </Stack>
      )}
    </Paper>
  )
}

export default function Cycles() {
  const { project, role } = useProject()
  const meta = useProjectMeta(project.id)
  const [params, changeAddress] = useAddress()
  const [usual, setUsual] = useState<BoardLayout>(readView)
  // A link's, else the one last used here.
  const asked = params.get('view')
  const view = asked === 'list' || asked === 'board' ? asked : usual
  const [issues, setIssues] = useState<Issue[] | null>(null)
  const [editing, setEditing] = useState<Cycle | null>(null)
  const [form, setForm] = useState({ name: '', goal: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const onIssues = useCallback((rows: Issue[]) => setIssues(rows), [])

  if (!meta) return <Loading />
  const cycles = meta.cycles
  const current = currentCycle(cycles)
  const number = Number(params.get('cycle'))
  const cycle = cycles.find((c) => c.number === number) ?? current ?? upcomingCycle(cycles)
  if (!cycle) {
    return (
      <Paper variant="outlined">
        <EmptyState title="No cycles yet">
          Cycles start on their own: the first begins this week, once the project can be changed (it isn’t archived).
        </EmptyState>
      </Paper>
    )
  }

  const pick = (c: Cycle) => {
    if (c.id === cycle.id) return
    setIssues(null)
    // The filters stay, over the other cycle's issues.
    changeAddress((now) => withParam(now, 'cycle', c.id === current?.id ? '' : String(c.number)))
  }
  const changeView = (v: BoardLayout) => {
    setUsual(v)
    writeView(v)
    changeAddress((now) => withParam(now, 'view', v))
  }

  function openEdit(c: Cycle) {
    setForm({ name: c.name, goal: c.goal })
    setError(null)
    setEditing(c)
  }

  async function save() {
    if (!editing) return
    setBusy(true)
    const { error: e } = await supabase.from('cycles').update({ name: form.name.trim(), goal: form.goal.trim() }).eq('id', editing.id)
    setBusy(false)
    if (e) return setError(errorMessage(e))
    setEditing(null)
    await invalidateProjectMeta(project.id)
  }

  return (
    <>
      <IssueBoard key={cycle.id} scope={{ cycle }} layout={view} onLayout={changeView} onIssues={onIssues}
        header={<CycleBar cycle={cycle} cycles={cycles} issues={issues} onPick={pick}
          onEdit={can.editCycles(role) && cycle.state !== 'past' ? () => openEdit(cycle) : undefined} />}
        emptyText={cycle.state === 'past'
          ? 'Nothing was finished in this cycle.'
          : can.planIssues(role)
            ? 'Nothing planned yet. Push issues here from the worklog, or create one.'
            : 'Nothing planned yet.'} />
      <FormDialog open={!!editing} title={`Edit ${editing?.name ?? 'cycle'}`} busy={busy} error={error} onSubmit={save} onClose={() => setEditing(null)}>
        <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
          helperText={`Leave empty for “Cycle ${editing?.number}”.`} slotProps={{ htmlInput: { maxLength: 80 } }} />
        <TextField label="Goal" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} multiline minRows={2}
          slotProps={{ htmlInput: { maxLength: 1000 } }} />
      </FormDialog>
    </>
  )
}
