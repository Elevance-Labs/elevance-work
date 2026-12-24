// Issues in the board's columns (board_columns, each holding one or more
// statuses): the Board's own issues, or a cycle's. Dragging a card into a
// column gives it the column's status (its own when the column already holds
// it) and, in assignee lanes, the assignee; within a column it reorders.
// Each card's menu does the same, flags it, and for admins and managers
// sends it elsewhere (back to the worklog, the board, a cycle). As a list
// (a cycle's default), the same issues are grouped by status in workflow
// order, or by assignee or epic, with the same menus.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Alert, Box, ButtonBase, Chip, IconButton, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography, alpha } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ViewKanbanOutlinedIcon from '@mui/icons-material/ViewKanbanOutlined'
import ViewListOutlinedIcon from '@mui/icons-material/ViewListOutlined'
import { useMe } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { can } from '../../lib/permissions'
import { addDays, errorMessage, nowIso, todayIso } from '../../lib/constants'
import { ISSUE_COLUMNS, byRank, rankForIndex, sumPoints } from '../../lib/issues'
import { boardColumns, placeKey, placePatch, placeTargets, statusForColumn, type ColumnWithStatuses } from '../../lib/cycles'
import { canMove } from '../../lib/workflow'
import type { Cycle, Issue } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { useProjectMeta } from '../../workspace/useProjectMeta'
import { emitIssueChange, useIssueChanges } from '../../workspace/issueEvents'
import { useLayout } from '../layoutContext'
import { Loading } from '../common'
import { BoardCard, WorklogRow, type MoveGroup } from '../IssueCard'
import { StatusLozenge } from '../IssueBits'
import AssigneeFilter from '../AssigneeFilter'
import { useFlagMenu } from '../issue/flagging'
import { useUnplanning } from '../issue/unplanning'
import { useProject } from '../../pages/project/projectContext'

// 'none': one set of columns on the board; groups by status in a list.
type GroupBy = 'none' | 'assignee' | 'epic'

// The Board: done issues stay on it this long after they're resolved.
const DONE_DAYS = 14

interface Lane {
  key: string
  title: string
  issues: Issue[]
}

/** The board's own issues, or one cycle's. */
export type BoardScope = { place: 'board' } | { cycle: Cycle }

/** In the board's columns, or a list grouped by status. */
export type BoardLayout = 'board' | 'list'

const colId = (lane: string, column: string) => `col:${lane}:${column}`

function Column({
  lane,
  column,
  issues,
  movesFor,
  editable,
  onCreate,
}: {
  lane: string
  column: ColumnWithStatuses
  issues: Issue[]
  movesFor: (i: Issue) => MoveGroup[]
  editable: boolean
  onCreate?: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: colId(lane, column.id), disabled: !column.statuses.length })
  return (
    <Box
      ref={setNodeRef}
      data-column={column.name}
      sx={{ bgcolor: isOver ? 'action.selected' : 'background.muted', borderRadius: 2, p: 1, minHeight: 120, display: 'flex', flexDirection: 'column', gap: 1 }}
    >
      <SortableContext items={issues.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        {issues.map((i) => <BoardCard key={i.id} issue={i} moves={movesFor(i)} draggable={editable} />)}
      </SortableContext>
      {onCreate && (
        <ButtonBase onClick={onCreate} sx={{ justifyContent: 'flex-start', gap: 1, px: 1, py: 0.75, borderRadius: 1, color: 'text.secondary',
          typography: 'body2', '&:hover': { bgcolor: 'action.hover' } }}>
          <AddIcon fontSize="small" /> Create issue
        </ButtonBase>
      )}
    </Box>
  )
}

export default function IssueBoard({
  scope,
  header,
  emptyText,
  onIssues,
  layout = 'board',
  onLayout,
}: {
  scope: BoardScope
  layout?: BoardLayout
  // Offered, a switch between the list and the board beside Group by.
  onLayout?: (layout: BoardLayout) => void
  header?: ReactNode
  emptyText: string
  // Told what the board holds, whenever that changes (the cycle's progress).
  onIssues?: (issues: Issue[]) => void
}) {
  const me = useMe()
  const { project, role } = useProject()
  const { statusesOf, typeById, profileById } = useWorkspace()
  const meta = useProjectMeta(project.id)
  const { openCreate } = useLayout()
  const statuses = statusesOf(project.id)
  const editable = can.editIssues(role)
  const plans = can.planIssues(role)
  const cycle = 'cycle' in scope ? scope.cycle : null
  const cycleId = cycle?.id ?? null
  const [issues, setIssues] = useState<Issue[] | null>(null)
  const [epics, setEpics] = useState<Issue[]>([])
  const [error, setError] = useState<string | null>(null)
  const [groupBy, setGroupBy] = useState<GroupBy>('none')
  const [text, setText] = useState('')
  const [people, setPeople] = useState<string[]>([])
  const [onlyFlagged, setOnlyFlagged] = useState(false)
  const [dragging, setDragging] = useState<Issue | null>(null)

  const columns = useMemo(() => boardColumns(meta?.columns ?? [], statuses), [meta, statuses])
  const columnOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of columns) for (const s of c.statuses) m.set(s.id, c.id)
    return m
  }, [columns])

  const load = useCallback(async () => {
    let q = supabase.from('issues').select(ISSUE_COLUMNS).eq('project_id', project.id)
    // A cycle shows everything it holds; the board what's open, or done lately.
    if (cycleId) q = q.eq('cycle_id', cycleId)
    else q = q.eq('place', 'board').or(`resolved_at.is.null,resolved_at.gte.${addDays(todayIso(), -DONE_DAYS)}`)
    const { data, error: e } = await q.order('rank')
    if (e) return setError(errorMessage(e))
    const rows = (data ?? []) as unknown as Issue[]
    setIssues(rows.filter((i) => typeById(i.type_id)?.level !== 'epic'))
    const epicIds = [...new Set(rows.map((i) => i.parent_id).filter((x): x is string => !!x))]
    if (epicIds.length) {
      const { data: parents } = await supabase.from('issues').select(ISSUE_COLUMNS).in('id', epicIds)
      setEpics((parents ?? []) as unknown as Issue[])
    } else setEpics([])
  }, [project.id, cycleId, typeById])

  useEffect(() => {
    load()
  }, [load])
  useIssueChanges(() => load())
  useEffect(() => {
    if (issues) onIssues?.(issues)
  }, [issues, onIssues])

  // Other people's moves arrive live (RLS still decides what's sent).
  const reloadSoon = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    const channel = supabase
      .channel(`board:${project.id}:${cycleId ?? 'board'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'issues', filter: `project_id=eq.${project.id}` }, () => {
        clearTimeout(reloadSoon.current)
        reloadSoon.current = setTimeout(() => load(), 400)
      })
      .subscribe()
    return () => {
      clearTimeout(reloadSoon.current)
      supabase.removeChannel(channel)
    }
  }, [project.id, cycleId, load])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const visible = useMemo(() => {
    const t = text.trim().toLowerCase()
    return (issues ?? []).filter((i) =>
      (!t || i.key.toLowerCase().includes(t) || i.title.toLowerCase().includes(t)) &&
      (!people.length || people.includes(i.assignee_id ?? 'none')) &&
      (!onlyFlagged || !!i.flag_reason)).sort(byRank)
  }, [issues, text, people, onlyFlagged])

  const epicOf = (i: Issue) => {
    if (!i.parent_id) return null
    const parent = epics.find((e) => e.id === i.parent_id) ?? (issues ?? []).find((x) => x.id === i.parent_id)
    if (!parent) return null
    if (typeById(parent.type_id)?.level === 'epic') return parent
    // A sub-task's epic is its parent's.
    return epics.find((e) => e.id === parent.parent_id) ?? null
  }

  const lanes: Lane[] = useMemo(() => {
    if (groupBy === 'none') return [{ key: 'all', title: '', issues: visible }]
    const keyOf = (i: Issue) => (groupBy === 'assignee' ? i.assignee_id ?? 'none' : epicOf(i)?.id ?? 'none')
    const keys = [...new Set(visible.map(keyOf))]
    const title = (k: string) =>
      groupBy === 'assignee'
        ? profileById(k === 'none' ? null : k)?.full_name ?? 'Unassigned'
        : epics.find((e) => e.id === k)?.title ?? 'No epic'
    return keys
      .sort((a, b) => (a === 'none' ? 1 : b === 'none' ? -1 : title(a).localeCompare(title(b))))
      .map((k) => ({ key: k, title: title(k), issues: visible.filter((i) => keyOf(i) === k) }))
    // epicOf reads epics and issues, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupBy, visible, epics, issues, profileById])

  const inColumn = (rows: Issue[], columnId: string) => rows.filter((i) => columnOf.get(i.status_id) === columnId)

  async function save(issue: Issue, patch: Partial<Issue>) {
    const before = issues
    // A new status starts its age again (issues_guard).
    const shown = patch.status_id && patch.status_id !== issue.status_id ? { ...patch, status_since: nowIso() } : patch
    setIssues((rows) => rows && rows.map((r) => (r.id === issue.id ? { ...r, ...shown } : r)))
    setError(null)
    const { error: e } = await supabase.from('issues').update(patch).eq('id', issue.id)
    if (e) {
      setIssues(before)
      setError(errorMessage(e))
    }
  }

  // What the workflow allows (always anything when it isn't restricted).
  const may = (from: string, to: string) => canMove(project, meta?.transitions ?? [], from, to)

  async function move(issue: Issue, column: ColumnWithStatuses, index: number | 'end', lane?: string, statusId?: string) {
    const status = statusId ?? statusForColumn(column, issue.status_id, (to) => may(issue.status_id, to))
    if (!status) {
      const from = statuses.find((s) => s.id === issue.status_id)?.name ?? 'its status'
      return setError(`The workflow doesn’t allow moving ${issue.key} from ${from} to ${column.name}.`)
    }
    const others = inColumn(issues ?? [], column.id).filter((i) => i.id !== issue.id).sort(byRank)
    const at = index === 'end' ? others.length : index
    let rank = rankForIndex(others, at, issue.id)
    if (rank === null) {
      await supabase.rpc('project_rerank', { p_project: project.id })
      const { data } = await supabase.from('issues').select('id, rank').eq('project_id', project.id)
      const ranks = new Map(((data ?? []) as { id: string; rank: number }[]).map((r) => [r.id, r.rank]))
      rank = rankForIndex(others.map((i) => ({ ...i, rank: ranks.get(i.id) ?? i.rank })), at, issue.id) ?? 0
    }
    const patch: Partial<Issue> = { status_id: status, rank }
    if (groupBy === 'assignee' && lane !== undefined) {
      const assignee = lane === 'none' ? null : lane
      if (assignee !== issue.assignee_id) patch.assignee_id = assignee
    }
    await save(issue, patch)
  }

  // Elsewhere: it leaves this board (the database checks who may).
  async function send(issue: Issue, patch: Pick<Issue, 'place' | 'cycle_id'>) {
    setError(null)
    const { error: e } = await supabase.from('issues').update(patch).eq('id', issue.id)
    if (e) return setError(errorMessage(e))
    setIssues((rows) => rows && rows.filter((r) => r.id !== issue.id))
    emitIssueChange(issue.id)
  }

  const flags = useFlagMenu(setError)
  const unplanning = useUnplanning()
  const movesFor = (i: Issue): MoveGroup[] => {
    if (!editable) return []
    const columnId = columnOf.get(i.status_id)
    const groups: MoveGroup[] = [
      {
        title: 'Move to',
        options: columns.flatMap((c) => c.statuses.map((s) => ({
          label: c.statuses.length > 1 ? `${c.name}: ${s.name}` : c.name,
          disabled: s.id === i.status_id || !may(i.status_id, s.id),
          onSelect: () => move(i, c, 'end', undefined, s.id),
        }))),
      },
    ]
    const column = columns.find((c) => c.id === columnId)
    if (column) {
      groups.push({
        title: 'Order',
        options: [
          { label: layout === 'list' ? 'To the top' : 'Top of column', onSelect: () => move(i, column, 0) },
          { label: layout === 'list' ? 'To the bottom' : 'Bottom of column', onSelect: () => move(i, column, 'end') },
        ],
      })
    }
    groups.push(flags.group(i))
    const level = typeById(i.type_id)?.level
    if (plans && level !== 'subtask' && meta) {
      groups.push({
        title: 'Send to',
        options: placeTargets(project, meta.cycles, level)
          .filter((t) => t.key !== placeKey(i))
          .map((t) => ({ label: t.label, onSelect: () => unplanning.ask([i], t.place, () => send(i, placePatch(t))) })),
      })
    }
    return groups
  }

  function onDragStart(e: DragStartEvent) {
    setDragging((issues ?? []).find((i) => i.id === e.active.id) ?? null)
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null)
    const issue = (issues ?? []).find((i) => i.id === e.active.id)
    if (!issue || !e.over) return
    const overId = String(e.over.id)
    let column: ColumnWithStatuses | undefined
    let lane: string | undefined
    let index: number | 'end'
    if (overId.startsWith('col:')) {
      const [, l, c] = overId.split(':')
      lane = l
      column = columns.find((x) => x.id === c)
      index = 'end'
    } else {
      const target = (issues ?? []).find((i) => i.id === overId)
      if (!target) return
      column = columns.find((x) => x.id === columnOf.get(target.status_id))
      if (!column) return
      lane = groupBy === 'assignee' ? target.assignee_id ?? 'none' : undefined
      const list = inColumn(issues ?? [], column.id).sort(byRank)
      const from = list.findIndex((i) => i.id === issue.id)
      const to = list.findIndex((i) => i.id === target.id)
      // Taking the target's place puts it before the target, or after it when
      // dragged down its own column: either way, index `to` among the others.
      if (from === to) return
      index = to
    }
    if (column) move(issue, column, index, lane)
  }

  if (!issues || !meta) return <Loading />

  const offBoard = layout === 'board' ? issues.filter((i) => !columnOf.has(i.status_id)) : []
  // Everyone with work here, and you (when you can take some).
  const assignees = [...new Set([...(editable ? [me.id] : []), ...issues.map((i) => i.assignee_id ?? 'none')])]
  const columnsTemplate = { xs: `repeat(${columns.length}, 272px)`, lg: `repeat(${columns.length}, minmax(220px, 1fr))` }
  const createIn = columns.find((c) => c.statuses.length)
  // The list: by status in workflow order, else the lanes, each in status order.
  const statusOrder = new Map(statuses.map((st) => [st.id, st.position]))
  const listGroups: { key: string; title: string; head: ReactNode; rows: Issue[]; statusId?: string }[] = groupBy === 'none'
    ? [...statuses].sort((a, b) => a.position - b.position)
      .map((st) => ({ key: st.id, title: st.name, head: <StatusLozenge status={st} />, rows: visible.filter((i) => i.status_id === st.id), statusId: st.id }))
      .filter((g) => g.rows.length)
    : lanes.map((l) => ({
      key: l.key,
      title: l.title,
      head: <Typography variant="subtitle2">{l.title}</Typography>,
      rows: [...l.issues].sort((a, b) => (statusOrder.get(a.status_id) ?? 0) - (statusOrder.get(b.status_id) ?? 0) || byRank(a, b)),
    }))

  return (
    <Box>
      {header}
      <Stack direction="row" spacing={1.5} sx={{ mb: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <TextField placeholder="Filter this board" value={text} onChange={(e) => setText(e.target.value)}
          slotProps={{ htmlInput: { 'aria-label': 'Filter this board' } }} sx={{ width: { xs: '100%', sm: 200 }, bgcolor: 'background.paper' }} />
        <AssigneeFilter assignees={assignees} value={people} onChange={setPeople} unassigned />
        {(onlyFlagged || issues.some((i) => i.flag_reason)) && (
          <Chip label="Flagged" clickable color={onlyFlagged ? 'primary' : 'default'} variant={onlyFlagged ? 'filled' : 'outlined'}
            aria-pressed={onlyFlagged} onClick={() => setOnlyFlagged((v) => !v)} />
        )}
        <Box sx={{ flexGrow: 1 }} />
        {onLayout && (
          <ToggleButtonGroup exclusive size="small" value={layout} aria-label="Show as"
            onChange={(_, v: BoardLayout | null) => v && onLayout(v)}>
            <ToggleButton value="list" aria-label="List"><Tooltip title="List"><ViewListOutlinedIcon fontSize="small" /></Tooltip></ToggleButton>
            <ToggleButton value="board" aria-label="Board"><Tooltip title="Board"><ViewKanbanOutlinedIcon fontSize="small" /></Tooltip></ToggleButton>
          </ToggleButtonGroup>
        )}
        <TextField select label="Group by" value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} sx={{ minWidth: 140 }}>
          <MenuItem value="none">{layout === 'list' ? 'Status' : 'None'}</MenuItem>
          <MenuItem value="assignee">Assignee</MenuItem>
          <MenuItem value="epic">Epic</MenuItem>
        </TextField>
      </Stack>
      {error && <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>{error}</Alert>}
      {offBoard.length > 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {offBoard.length} issue{offBoard.length === 1 ? ' is' : 's are'} in a status that isn’t on the board
          ({[...new Set(offBoard.map((i) => statuses.find((s) => s.id === i.status_id)?.name))].join(', ')}).
          {can.manageProject(role) && <> Put {offBoard.length === 1 ? 'it' : 'them'} in a column in <Link to={`/projects/${project.key}/settings?tab=board`}>Settings</Link>.</>}
        </Alert>
      )}
      {layout === 'list' ? (
        <Stack spacing={2}>
          {listGroups.map((g) => (
            <Paper key={g.key} variant="outlined" data-group={g.title}
              sx={{ overflow: 'hidden', '& > [data-issue]:last-of-type': { borderBottom: 0 } }}>
              <Stack direction="row" spacing={1} sx={{ px: 1.5, py: 0.75, alignItems: 'center', bgcolor: 'background.muted', borderBottom: 1, borderColor: 'divider' }}>
                {g.head}
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, flexGrow: 1 }}>
                  {g.rows.length}{sumPoints(g.rows) ? ` · ${sumPoints(g.rows)} effort` : ''}
                </Typography>
                {g.statusId && editable && (!cycle || cycle.state !== 'past') && (
                  <Tooltip title={`Create an issue in ${g.title}`}>
                    <IconButton size="small" aria-label={`Create issue in ${g.title}`} sx={{ p: 0.25 }}
                      onClick={() => openCreate({ projectId: project.id, place: cycle ? 'cycle' : 'board', cycleId, statusId: g.statusId })}>
                      <AddIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </Stack>
              {g.rows.map((i) => <WorklogRow key={i.id} issue={i} moves={movesFor(i)} draggable={false} />)}
            </Paper>
          ))}
          {issues.length > 0 && !visible.length && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>Nothing matches these filters.</Typography>
          )}
        </Stack>
      ) : !columns.length ? (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          This board has no columns yet.{can.manageProject(role) && <> Add them in <Link to={`/projects/${project.key}/settings?tab=board`}>Settings</Link>.</>}
        </Typography>
      ) : (
        <Box sx={{ overflowX: 'auto', pb: 1 }}>
          <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragEnd={onDragEnd}
            onDragCancel={() => setDragging(null)}>
            <Box sx={{ display: 'grid', gridTemplateColumns: columnsTemplate, gap: 1.5, position: 'sticky', top: 0, zIndex: 1, mb: 1 }}>
              {columns.map((c) => {
                const n = inColumn(visible, c.id)
                const over = c.wip_limit !== null && n.length > c.wip_limit
                return (
                  <Stack key={c.id} direction="row" spacing={1} sx={{ px: 1, py: 0.75, alignItems: 'center', bgcolor: (t) => (over ? alpha(t.palette.error.main, t.palette.mode === 'dark' ? 0.24 : 0.1) : t.palette.background.muted), borderRadius: 2 }}>
                    <Tooltip title={c.statuses.length > 1 ? c.statuses.map((s) => s.name).join(', ') : ''}>
                      <Typography variant="caption" sx={{ fontWeight: 700, textTransform: 'uppercase', color: 'text.secondary', flexGrow: 1 }} noWrap>
                        {c.name}
                      </Typography>
                    </Tooltip>
                    <Tooltip title={c.wip_limit ? `Work-in-progress limit: ${c.wip_limit}` : `${sumPoints(n)} effort`}>
                      <Typography variant="caption" sx={{ color: over ? 'error.main' : 'text.secondary', fontWeight: 600 }}>
                        {n.length}{c.wip_limit ? ` / ${c.wip_limit}` : ''}
                      </Typography>
                    </Tooltip>
                  </Stack>
                )
              })}
            </Box>
            {lanes.map((lane) => (
              <Box key={lane.key} sx={{ mb: 2 }}>
                {groupBy !== 'none' && (
                  <Typography variant="subtitle2" sx={{ mb: 1, position: 'sticky', left: 0 }}>
                    {lane.title} <Typography component="span" variant="caption" sx={{ color: 'text.secondary' }}>({lane.issues.length})</Typography>
                  </Typography>
                )}
                <Box sx={{ display: 'grid', gridTemplateColumns: columnsTemplate, gap: 1.5 }}>
                  {columns.map((c) => (
                    <Column key={c.id} lane={lane.key} column={c} issues={inColumn(lane.issues, c.id)}
                      movesFor={movesFor} editable={editable}
                      onCreate={editable && c.id === createIn?.id && groupBy === 'none' && (!cycle || cycle.state !== 'past')
                        ? () => openCreate({ projectId: project.id, place: cycle ? 'cycle' : 'board', cycleId, statusId: c.statuses[0].id })
                        : undefined} />
                  ))}
                </Box>
              </Box>
            ))}
            <DragOverlay>{dragging && <BoardCard issue={dragging} moves={[]} overlay />}</DragOverlay>
          </DndContext>
        </Box>
      )}
      {!issues.length && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 2 }}>{emptyText}</Typography>
      )}
      {flags.dialog}
      {unplanning.dialog}
    </Box>
  )
}
