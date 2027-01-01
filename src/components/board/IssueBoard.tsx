// Issues in the board's columns (board_columns, each holding one or more
// statuses): the Board's own issues, or a cycle's. Dragging a card into a
// column gives it the column's status (its own when the column already holds
// it) and, in owner lanes, the owner; within a column it reorders.
// Each card's menu does the same, flags it, and for admins and managers
// sends it elsewhere (back to the worklog, the board, a cycle). As a list
// (a cycle's default), the same issues are grouped by status in workflow
// order, or by owner or epic, with the same menus. Its filters and grouping
// are in the address (lib/boardFilter). Sub-tasks are never cards: they're
// within their parent's (./Subtasks), opened one by one or all at once; an
// open one brings its parent here if it isn't, so no work goes missing.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Alert, Box, ButtonBase, Chip, IconButton, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography, alpha, type Theme } from '@mui/material'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import AddIcon from '@mui/icons-material/Add'
import ViewKanbanOutlinedIcon from '@mui/icons-material/ViewKanbanOutlined'
import ViewListOutlinedIcon from '@mui/icons-material/ViewListOutlined'
import { useMe } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { can } from '../../lib/permissions'
import { addDays, errorMessage, nowIso, todayIso } from '../../lib/constants'
import { ISSUE_COLUMNS, byRank, peopleOn, rankForIndex, sumPoints } from '../../lib/issues'
import { NO_VALUE } from '../../lib/filters'
import { boardColumns, placeKey, placePatch, placeTargets, statusForColumn, type ColumnWithStatuses } from '../../lib/cycles'
import { canMove } from '../../lib/workflow'
import { boardViewFromParams, boardViewToParams, isNarrowed, viewMatcher, type BoardGroup, type BoardView, type BoardFilter as BoardFields } from '../../lib/boardFilter'
import { fetchAll, fetchByIds } from '../../lib/paging'
import { featureOn } from '../../lib/projectFeatures'
import type { Cycle, DevLink, Issue } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { useProjectMeta } from '../../workspace/useProjectMeta'
import { emitIssueChange, useIssueChanges } from '../../workspace/issueEvents'
import { FILLS_SCREEN, PAGE_GAP, stickyHead, useLayout } from '../layoutContext'
import { Loading } from '../common'
import { BoardCard, WorklogRow, type MoveGroup } from '../IssueCard'
import { PullMark } from '../DevLinkBits'
import { StatusLozenge } from '../IssueBits'
import PeopleFilter from '../PeopleFilter'
import { useDraft } from '../issuelist/useDraft'
import { useAddress, withParam } from '../useAddress'
import { useClosing } from '../issue/closing'
import { useFlagMenu } from '../issue/flagging'
import { useOwning } from '../issue/owning'
import { useUnplanning } from '../issue/unplanning'
import { useProject } from '../../pages/project/projectContext'
import BoardFilter from './BoardFilter'
import ProjectFilters from './ProjectFilters'
import { CardSubtasks, SubtaskRows, SubtaskToggle, type SubtasksOf } from './Subtasks'
import { usePulls } from './usePulls'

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

// Where a dragged card lands: in the column under the pointer, at its nearest
// card, or at the end when below them all. (Columns run the height of the
// board, so the nearest corners alone would often be a neighbour's.) Between
// columns, or by keyboard, the nearest.
const collide: CollisionDetection = (args) => {
  const at = args.pointerCoordinates
  const column = pointerWithin(args).find((c) => String(c.id).startsWith('col:'))
  if (!at || !column) return closestCorners(args)
  const cards = args.droppableContainers.filter((d) => d.data.current?.sortable?.containerId === column.id)
  const bottoms = cards.map((d) => args.droppableRects.get(d.id)?.bottom ?? -Infinity)
  if (at.y > Math.max(-Infinity, ...bottoms)) return [column]
  const pointer = { top: at.y, bottom: at.y, left: at.x, right: at.x, width: 0, height: 0 }
  return closestCenter({ ...args, collisionRect: pointer, droppableContainers: cards })
}

/** One column's background, top to bottom: red when over its limit, tinted under a dragged card. Opaque. */
const columnBg = (over: boolean, isOver = false) => (t: Theme) => {
  const tint = isOver ? t.palette.action.selected : over ? alpha(t.palette.error.main, t.palette.mode === 'dark' ? 0.16 : 0.08) : null
  return { backgroundColor: t.palette.background.muted, backgroundImage: tint ? `linear-gradient(${tint}, ${tint})` : 'none' }
}

const isOverLimit = (column: ColumnWithStatuses, issues: Issue[]) => column.wip_limit !== null && issues.length > column.wip_limit

/**
 * Every column's width, however many there are: it follows the window (and so
 * the browser's zoom), and the board scrolls sideways past what fits.
 */
const COLUMN_WIDTH = 'clamp(272px, 20vw, 340px)'

function ColumnHead({ column: c, issues }: { column: ColumnWithStatuses; issues: Issue[] }) {
  return (
    <Stack direction="row" spacing={1} sx={{ px: 2, py: 1, alignItems: 'center', flexShrink: 0 }}>
      <Tooltip title={c.statuses.length > 1 ? c.statuses.map((s) => s.name).join(', ') : ''}>
        <Typography variant="caption" sx={{ fontWeight: 700, textTransform: 'uppercase', color: 'text.secondary', flexGrow: 1 }} noWrap>
          {c.name}
        </Typography>
      </Tooltip>
      <Tooltip title={c.wip_limit ? `Work-in-progress limit: ${c.wip_limit}` : `${sumPoints(issues)} effort`}>
        <Typography variant="caption" sx={{ color: isOverLimit(c, issues) ? 'error.main' : 'text.secondary', fontWeight: 600 }}>
          {issues.length}{c.wip_limit ? ` / ${c.wip_limit}` : ''}
        </Typography>
      </Tooltip>
    </Stack>
  )
}

/**
 * A column: its heading, its cards, which scroll, and Create at its foot. In lanes,
 * one lane's part of it: only the cards (the board draws the rest).
 */
function Column({
  lane,
  column,
  issues,
  movesFor,
  subtasksFor,
  pulls,
  editable,
  inLane,
  onCreate,
}: {
  lane: string
  column: ColumnWithStatuses
  issues: Issue[]
  movesFor: (i: Issue) => MoveGroup[]
  subtasksFor: (i: Issue) => SubtasksOf | null
  pulls: Map<string, DevLink>
  editable: boolean
  inLane: boolean
  onCreate?: () => void
}) {
  const id = colId(lane, column.id)
  const { setNodeRef, isOver } = useDroppable({ id, disabled: !column.statuses.length })
  return (
    <Box
      ref={setNodeRef}
      data-column={column.name}
      sx={[
        { display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 120 },
        inLane ? { bgcolor: isOver ? 'action.selected' : 'transparent' } : { borderRadius: 2, overflow: 'hidden', [FILLS_SCREEN]: { minHeight: 0 } },
        !inLane && columnBg(isOverLimit(column, issues), isOver),
      ]}
    >
      {!inLane && <ColumnHead column={column} issues={issues} />}
      <Box data-cards sx={{ display: 'flex', flexDirection: 'column', gap: 1, p: 1, pt: inLane ? 1 : 0, '& > *': { flexShrink: 0 },
        ...(!inLane && { flexGrow: 1, [FILLS_SCREEN]: { minHeight: 0, overflowY: 'auto' } }) }}>
        <SortableContext id={id} items={issues.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          {issues.map((i) => {
            const subtasks = subtasksFor(i)
            return <BoardCard key={i.id} issue={i} moves={movesFor(i)} draggable={editable} pull={pulls.get(i.id)}
              below={subtasks && <CardSubtasks {...subtasks} />} />
          })}
        </SortableContext>
      </Box>
      {/* At the column's foot, always in reach: the cards scroll above it. */}
      {onCreate && (
        <ButtonBase onClick={onCreate} sx={{ flexShrink: 0, justifyContent: 'flex-start', gap: 1, m: 1, mt: 0.5, px: 1, py: 0.75, borderRadius: 1,
          color: 'text.secondary', typography: 'body2', '&:hover': { bgcolor: 'action.hover' } }}>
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
  // Told what the board holds, whenever that changes (the cycle's progress),
  // sub-tasks counting as part of their parents.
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
  // Sub-tasks of what's here that aren't: done long ago, or in an earlier cycle.
  const [elsewhere, setElsewhere] = useState<Issue[]>([])
  const [epics, setEpics] = useState<Issue[]>([])
  const [error, setError] = useState<string | null>(null)
  const [params, changeAddress] = useAddress()
  const asked = useMemo(() => boardViewFromParams(params), [params])
  const { people, flagged: onlyFlagged, group: groupBy, subtasks: showSubtasks, fields } = asked
  const setView = (patch: (v: BoardView) => Partial<BoardView>, saved?: string) => changeAddress((now) => {
    const view = boardViewFromParams(now)
    const base = saved === undefined ? now : withParam(now, 'saved', saved)
    const next = boardViewToParams({ ...view, ...patch(view) }, base)
    // Where there's a choice, a link says which: whoever opens it may be used to the other.
    if (onLayout && !next.has('view')) next.set('view', layout)
    return next
  })
  const [text, setText] = useDraft(asked.text, (v) => setView(() => ({ text: v })))
  const openSaved = (id: string | null, to?: BoardFields) => setView(() => (to ? { fields: to } : {}), id ?? '')
  const [dragging, setDragging] = useState<Issue | null>(null)
  // Whose sub-tasks were opened or folded by hand, since all were.
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const everything = useMemo(() => issues && [...issues, ...elsewhere], [issues, elsewhere])
  const pulls = usePulls(everything, featureOn(project, 'development'))

  const columns = useMemo(() => boardColumns(meta?.columns ?? [], statuses), [meta, statuses])
  const columnOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of columns) for (const s of c.statuses) m.set(s.id, c.id)
    return m
  }, [columns])

  // Parents filtered to are named even when nothing here is under them (a
  // link, or the filter kept from another cycle).
  const parentsAsked = useRef(fields.parent)
  useEffect(() => {
    parentsAsked.current = fields.parent
  }, [fields.parent])

  const load = useCallback(async () => {
    const { data, error: e } = await fetchAll<Issue>((from, to) => {
      const q = supabase.from('issues').select(ISSUE_COLUMNS).eq('project_id', project.id)
      // A cycle shows everything it holds; the board what's open, or done lately.
      return (cycleId ? q.eq('cycle_id', cycleId)
        : q.eq('place', 'board').or(`resolved_at.is.null,resolved_at.gte.${addDays(todayIso(), -DONE_DAYS)}`)).order('id').range(from, to)
    })
    if (e) return setError(errorMessage(e))
    const rows = data ?? []
    const levelOf = (i: Issue) => typeById(i.type_id)?.level
    const own = rows.filter((i) => levelOf(i) !== 'epic')
    const here = new Set(own.map((i) => i.id))
    // Open sub-tasks whose parent isn't here (done long ago, or in an earlier
    // cycle): it's shown too, to hold them. Waited for, so it doesn't flicker.
    const held = new Set(own.flatMap((i) => (levelOf(i) === 'subtask' && !i.resolved_at && i.parent_id && !here.has(i.parent_id) ? [i.parent_id] : [])))
    if (!held.size) setIssues(own)
    let shown = own
    const epicIds = [...new Set([...rows.map((i) => i.parent_id), ...(parentsAsked.current ?? [])].filter((x): x is string => !!x && x !== NO_VALUE))]
    if (epicIds.length) {
      const { data: parents } = await supabase.from('issues').select(ISSUE_COLUMNS).in('id', epicIds)
      const above = (parents ?? []) as unknown as Issue[]
      setEpics(above)
      shown = [...own, ...above.filter((p) => held.has(p.id))]
    } else setEpics([])
    if (held.size) setIssues(shown)
    // All of a card's sub-tasks count, not only those read with it. An extra: without it, those do.
    const { data: subtasks } = await fetchByIds<Issue>(shown.filter((i) => levelOf(i) === 'standard').map((i) => i.id), (ids, from, to) =>
      supabase.from('issues').select(ISSUE_COLUMNS).in('parent_id', ids).order('id').range(from, to))
    if (subtasks) setElsewhere(subtasks.filter((i) => !here.has(i.id)))
  }, [project.id, cycleId, typeById])

  useEffect(() => {
    load()
  }, [load])
  useIssueChanges(() => load())
  // A saved filter can ask for a parent not read yet: read it, to name it.
  const unread = !!issues && (fields.parent ?? []).some((id) => id !== NO_VALUE && ![...issues, ...epics].some((i) => i.id === id))
  const parentKey = (fields.parent ?? []).join()
  useEffect(() => {
    if (unread) load()
    // Once per choice: one you can't see stays unread.
  }, [unread, parentKey, load])
  const isSubtask = useCallback((i: Issue) => typeById(i.type_id)?.level === 'subtask', [typeById])
  const cards = useMemo(() => issues && issues.filter((i) => !isSubtask(i)), [issues, isSubtask])
  const subtasksOf = useMemo(() => {
    const m = new Map<string, Issue[]>()
    for (const i of [...(everything ?? [])].sort(byRank)) if (i.parent_id && isSubtask(i)) m.set(i.parent_id, [...(m.get(i.parent_id) ?? []), i])
    return m
  }, [everything, isSubtask])
  useEffect(() => {
    // Not a parent that is only here for its sub-tasks.
    if (cards) onIssues?.(cards.filter((i) => !cycleId || i.cycle_id === cycleId))
  }, [cards, cycleId, onIssues])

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

  // The cards and their parents, by id (a sub-task's parent is often a card).
  const known = useMemo(() => new Map([...epics, ...(issues ?? [])].map((i) => [i.id, i])), [epics, issues])
  const find = useCallback((id: string) => known.get(id), [known])

  // A card also stays for a sub-task within it that passes the filters.
  const matches = useMemo(() => viewMatcher({ ...asked, text }, find, meta?.fields ?? []), [asked, text, find, meta])
  const visible = useMemo(() => (cards ?? []).filter((i) => matches(i) || !!subtasksOf.get(i.id)?.some(matches)).sort(byRank),
    [cards, matches, subtasksOf])

  const epicOf = (i: Issue) => {
    if (!i.parent_id) return null
    return find(i.parent_id) ?? null
  }

  const lanes: Lane[] = useMemo(() => {
    if (groupBy === 'none') return [{ key: 'all', title: '', issues: visible }]
    const keyOf = (i: Issue) => (groupBy === 'owner' ? i.assignee_id ?? 'none' : epicOf(i)?.id ?? 'none')
    const keys = [...new Set(visible.map(keyOf))]
    const title = (k: string) =>
      groupBy === 'owner'
        ? profileById(k === 'none' ? null : k)?.full_name ?? 'No owner'
        : epics.find((e) => e.id === k)?.title ?? 'No epic'
    return keys
      .sort((a, b) => (a === 'none' ? 1 : b === 'none' ? -1 : title(a).localeCompare(title(b))))
      .map((k) => ({ key: k, title: title(k), issues: visible.filter((i) => keyOf(i) === k) }))
    // epicOf reads epics and issues, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupBy, visible, epics, issues, profileById])

  const inColumn = (rows: Issue[], columnId: string) => rows.filter((i) => columnOf.get(i.status_id) === columnId)

  async function save(issue: Issue, patch: Partial<Issue>) {
    // A new status starts its age again (issues_guard).
    const shown = { ...patch,
      ...(patch.status_id && patch.status_id !== issue.status_id && { status_since: nowIso() }),
      // Made the owner, an assignee stops being one.
      ...(patch.assignee_id && { coassignee_ids: issue.coassignee_ids.filter((id) => id !== patch.assignee_id) }) }
    // Only what changes: the rest may have since `issue` was read (a flag removed to close it).
    const put = (values: Partial<Issue>) => {
      const patched = (rows: Issue[]) => rows.map((r) => (r.id === issue.id ? { ...r, ...values } : r))
      setIssues((rows) => rows && patched(rows))
      setElsewhere(patched)
    }
    put(shown)
    setError(null)
    const { error: e } = await supabase.from('issues').update(patch).eq('id', issue.id)
    if (e) {
      put(Object.fromEntries(Object.keys(shown).map((k) => [k, issue[k as keyof Issue]])))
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
      const { data } = await fetchAll<Pick<Issue, 'id' | 'rank'>>((from, to) =>
        supabase.from('issues').select('id, rank').eq('project_id', project.id).order('id').range(from, to))
      const ranks = new Map((data ?? []).map((r) => [r.id, r.rank]))
      rank = rankForIndex(others.map((i) => ({ ...i, rank: ranks.get(i.id) ?? i.rank })), at, issue.id) ?? 0
    }
    const patch: Partial<Issue> = { status_id: status, rank }
    if (groupBy === 'owner' && lane !== undefined) {
      const owner = lane === 'none' ? null : lane
      if (!owner && issue.assignee_id) return setError(`${issue.key} needs an owner: work on the Board or in a cycle has one.`)
      if (owner !== issue.assignee_id) patch.assignee_id = owner
    }
    await closing.ask([issue], status, () => save(issue, patch))
  }

  // Elsewhere: it leaves this board (the database checks who may).
  async function send(issue: Issue, patch: Partial<Issue>) {
    setError(null)
    const { error: e } = await supabase.from('issues').update(patch).eq('id', issue.id)
    if (e) return setError(errorMessage(e))
    setIssues((rows) => rows && rows.filter((r) => r.id !== issue.id))
    emitIssueChange(issue.id)
  }

  const closing = useClosing((i) => subtasksOf.get(i.id) ?? [])
  const flags = useFlagMenu(setError)
  const unplanning = useUnplanning()
  const owning = useOwning(project)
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
    if (plans && meta) {
      groups.push({
        title: 'Send to',
        options: placeTargets(project, meta.cycles, level)
          .filter((t) => t.key !== placeKey(i))
          .map((t) => ({ label: t.label, onSelect: () => unplanning.ask([i], t.place, () =>
            owning.ask([i], placePatch(t), (withOwner) => send(i, { ...placePatch(t), ...withOwner(i) }))) })),
      })
    }
    return groups
  }

  const subtasksFor = (i: Issue): SubtasksOf | null => {
    const subtasks = subtasksOf.get(i.id)
    if (!subtasks) return null
    // Here only for a sub-task of its own: opened, to show why.
    const open = opened[i.id] ?? (showSubtasks || (isNarrowed({ ...asked, text }) && !matches(i)))
    return {
      parent: i, subtasks, open, pulls, may,
      onToggle: () => setOpened((now) => ({ ...now, [i.id]: !open })),
      onStatus: editable ? (s, statusId) => closing.ask([s], statusId, () => save(s, { status_id: statusId })) : undefined,
    }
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
      lane = groupBy === 'owner' ? target.assignee_id ?? 'none' : undefined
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

  if (!issues || !everything || !cards || !meta) return <Loading />

  const offBoard = layout === 'board' ? cards.filter((i) => !columnOf.has(i.status_id)) : []
  // Everyone with work here, you (when you can take some), and whoever it's filtered to.
  const onIt = [...new Set([...(editable ? [me.id] : []), ...everything.flatMap(peopleOn), ...people])]
  const columnsTemplate = `repeat(${columns.length}, ${COLUMN_WIDTH})`
  const columnsWidth = `calc(${columns.length} * ${COLUMN_WIDTH} + ${(columns.length - 1) * 12}px)`
  const createIn = columns.find((c) => c.statuses.length)
  const columnFor = (lane: Lane, c: ColumnWithStatuses) => (
    <Column key={c.id} lane={lane.key} column={c} issues={inColumn(lane.issues, c.id)}
      movesFor={movesFor} subtasksFor={subtasksFor} pulls={pulls} editable={editable} inLane={groupBy !== 'none'}
      onCreate={editable && c.id === createIn?.id && groupBy === 'none' && (!cycle || cycle.state !== 'past')
        ? () => openCreate({ projectId: project.id, place: cycle ? 'cycle' : 'board', cycleId, statusId: c.statuses[0].id })
        : undefined} />
  )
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
    // On the board, as tall as the page: the columns take what's left.
    <Box sx={layout === 'board' ? { [FILLS_SCREEN]: { height: `calc(100% - ${PAGE_GAP}px)`, display: 'flex', flexDirection: 'column', '& > *': { flexShrink: 0 } } } : undefined}>
      {header}
      <Stack direction="row" spacing={1.5} sx={{ mb: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <TextField placeholder="Filter this board" value={text} onChange={(e) => setText(e.target.value)}
          slotProps={{ htmlInput: { 'aria-label': 'Filter this board' } }} sx={{ width: { xs: '100%', sm: 200 }, bgcolor: 'background.paper' }} />
        <PeopleFilter ids={onIt} value={people} onChange={(ids) => setView(() => ({ people: ids }))} />
        <BoardFilter issues={everything} shown={visible.length} total={cards.length} statuses={statuses} find={find} value={fields}
          onChange={(next) => setView((v) => ({ fields: next(v.fields) }))} />
        <ProjectFilters value={fields} savedId={params.get('saved')} onOpen={openSaved} />
        {(onlyFlagged || everything.some((i) => i.flag_reason)) && (
          <Chip label="Flagged" clickable color={onlyFlagged ? 'primary' : 'default'} variant={onlyFlagged ? 'filled' : 'outlined'}
            aria-pressed={onlyFlagged} onClick={() => setView((v) => ({ flagged: !v.flagged }))} />
        )}
        <Box sx={{ flexGrow: 1 }} />
        {(showSubtasks || subtasksOf.size > 0) && (
          <Tooltip title={showSubtasks ? 'Fold all sub-tasks' : 'Open all sub-tasks'}>
            <ToggleButton size="small" value="subtasks" aria-label="Show sub-tasks" selected={showSubtasks}
              onChange={() => {
                setOpened({})
                setView((v) => ({ subtasks: !v.subtasks }))
              }}>
              <AccountTreeOutlinedIcon fontSize="small" />
            </ToggleButton>
          </Tooltip>
        )}
        {onLayout && (
          <ToggleButtonGroup exclusive size="small" value={layout} aria-label="Show as"
            onChange={(_, v: BoardLayout | null) => v && onLayout(v)}>
            <ToggleButton value="list" aria-label="List"><Tooltip title="List"><ViewListOutlinedIcon fontSize="small" /></Tooltip></ToggleButton>
            <ToggleButton value="board" aria-label="Board"><Tooltip title="Board"><ViewKanbanOutlinedIcon fontSize="small" /></Tooltip></ToggleButton>
          </ToggleButtonGroup>
        )}
        <TextField select label="Group by" value={groupBy} onChange={(e) => setView(() => ({ group: e.target.value as BoardGroup }))} sx={{ minWidth: 140 }}>
          <MenuItem value="none">{layout === 'list' ? 'Status' : 'None'}</MenuItem>
          <MenuItem value="owner">Owner</MenuItem>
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
      {!cards.length && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>{emptyText}</Typography>
      )}
      {cards.length > 0 && !visible.length && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>Nothing matches these filters.</Typography>
      )}
      {layout === 'list' ? (
        <Stack spacing={2}>
          {listGroups.map((g) => (
            <Paper key={g.key} variant="outlined" data-group={g.title}
              sx={{ overflow: 'clip', '& > [data-issue]:last-of-type': { borderBottom: 0 } }}>
              <Stack direction="row" spacing={1} sx={{ ...stickyHead, px: 1.5, py: 0.75, alignItems: 'center', bgcolor: 'background.muted', borderBottom: 1, borderColor: 'divider' }}>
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
              {g.rows.map((i) => {
                const subtasks = subtasksFor(i)
                return (
                  <Fragment key={i.id}>
                    <WorklogRow issue={i} moves={movesFor(i)} draggable={false}
                      extra={<>{subtasks && <SubtaskToggle {...subtasks} />}<PullMark pull={pulls.get(i.id)} size={18} /></>} />
                    {subtasks && <SubtaskRows {...subtasks} />}
                  </Fragment>
                )
              })}
            </Paper>
          ))}
        </Stack>
      ) : !columns.length ? (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          This board has no columns yet.{can.manageProject(role) && <> Add them in <Link to={`/projects/${project.key}/settings?tab=board`}>Settings</Link>.</>}
        </Typography>
      ) : (
        <DndContext sensors={sensors} collisionDetection={collide} onDragStart={onDragStart} onDragEnd={onDragEnd}
          onDragCancel={() => setDragging(null)}>
          {/* The rest of the screen (at least enough to work in); sideways it
              scrolls as one, down each column on its own, or all lanes together. */}
          <Box sx={{ overflow: 'auto', [FILLS_SCREEN]: { flex: '1 0 360px' } }}>
            {groupBy === 'none' ? (
              <Box sx={{ display: 'grid', gridTemplateColumns: columnsTemplate, gap: 1.5,
                [FILLS_SCREEN]: { height: '100%', gridTemplateRows: 'minmax(0, 1fr)' } }}>
                {columns.map((c) => columnFor(lanes[0], c))}
              </Box>
            ) : (
              <Box sx={{ position: 'relative', minHeight: '100%', width: columnsWidth }}>
                {/* The columns' backgrounds, behind every lane. */}
                <Box aria-hidden sx={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: columnsTemplate, gap: 1.5 }}>
                  {columns.map((c) => <Box key={c.id} sx={[{ borderRadius: 2 }, columnBg(isOverLimit(c, inColumn(visible, c.id)))]} />)}
                </Box>
                <Box sx={{ position: 'sticky', top: 0, zIndex: 2, display: 'grid', gridTemplateColumns: columnsTemplate, gap: 1.5, bgcolor: 'background.default' }}>
                  {columns.map((c) => {
                    const rows = inColumn(visible, c.id)
                    return (
                      <Box key={c.id} sx={[{ minWidth: 0, borderRadius: '16px 16px 0 0' }, columnBg(isOverLimit(c, rows))]}>
                        <ColumnHead column={c} issues={rows} />
                      </Box>
                    )
                  })}
                </Box>
                {lanes.map((lane) => (
                  <Box key={lane.key} sx={{ position: 'relative', pb: 1 }}>
                    <Typography variant="subtitle2" sx={{ px: 2, pt: 1, position: 'sticky', left: 0, width: 'fit-content' }}>
                      {lane.title} <Typography component="span" variant="caption" sx={{ color: 'text.secondary' }}>({lane.issues.length})</Typography>
                    </Typography>
                    <Box sx={{ display: 'grid', gridTemplateColumns: columnsTemplate, gap: 1.5 }}>
                      {columns.map((c) => columnFor(lane, c))}
                    </Box>
                  </Box>
                ))}
              </Box>
            )}
          </Box>
          <DragOverlay>{dragging && <BoardCard issue={dragging} moves={[]} overlay pull={pulls.get(dragging.id)} />}</DragOverlay>
        </DndContext>
      )}
      {closing.dialog}
      {flags.dialog}
      {unplanning.dialog}
      {owning.dialog}
    </Box>
  )
}
