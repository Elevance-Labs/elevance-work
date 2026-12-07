// The worklog: Triage (what's been proposed) above the Worklog (accepted,
// waiting to be planned), each in rank order. Admins and managers accept or
// decline what's in Triage, order the worklog, and push issues on to the
// Board or a cycle, by dragging, each row's menu, or a selection's bar;
// everyone who edits proposes issues to Triage (issues_guard puts them
// there). Quick filters narrow both lists; the Epics panel (as Jira's)
// filters by epic, and a row joins an epic by its chip, its menu, or being
// dropped on the epic in the panel. Rows can be selected (click, Cmd/Ctrl,
// Shift) and moved together.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import {
  Alert,
  Box,
  Button,
  Chip,
  Drawer,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined'
import CloseIcon from '@mui/icons-material/Close'
import BoltIcon from '@mui/icons-material/Bolt'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import DriveFileMoveOutlinedIcon from '@mui/icons-material/DriveFileMoveOutlined'
import { useMe } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { can } from '../../lib/permissions'
import { PLACE_LABELS, errorMessage, formatPoints } from '../../lib/constants'
import { ISSUE_COLUMNS, byRank, categoryOf, isDone, sumPoints } from '../../lib/issues'
import { isPlainKey } from '../../lib/search'
import { featureOn } from '../../lib/projectFeatures'
import { placeName, placePatch, placeTargets, type PlaceTarget } from '../../lib/cycles'
import {
  EMPTY_WORKLOG_FILTER,
  NO_EPIC,
  worklogFiltered,
  blockRanks,
  epicDropId,
  epicTargetOf,
  matchesWorklog,
  nextSelection,
  type WorklogFilter,
  type PickMode,
} from '../../lib/worklog'
import type { Issue, IssueLevel, StatusCategory } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { useProjectMeta } from '../../workspace/useProjectMeta'
import { emitIssueChange, useIssueChanges } from '../../workspace/issueEvents'
import { ConfirmDialog, Loading } from '../../components/common'
import { WorklogRow, type MoveGroup } from '../../components/IssueCard'
import { useFlagMenu } from '../../components/issue/flagging'
import AssigneeFilter from '../../components/AssigneeFilter'
import { EpicLozenge, EpicMenu, EpicsPanel } from '../../components/worklog/Epics'
import { TypeIcon } from '../../components/IssueBits'
import { useProject } from './projectContext'

/** The page's two lists. */
type ListId = 'triage' | 'worklog'
const LISTS: ListId[] = ['triage', 'worklog']
const listDropId = (list: ListId) => `list:${list}`
const EPIC_DROP = epicDropId('')

// Whether the Epics panel is open, remembered in this browser.
const PANEL_KEY = 'elevance.work.backlog-epics'
function readPanel() {
  try {
    return window.localStorage.getItem(PANEL_KEY) === '1'
  } catch {
    return false
  }
}
function writePanel(open: boolean) {
  try {
    window.localStorage.setItem(PANEL_KEY, open ? '1' : '0')
  } catch {
    // Storage can be refused (private windows); the choice then lasts the visit.
  }
}

// A row dropped on an epic in the panel goes there when the pointer is over
// it; anywhere else the lists sort as before, the epics left out.
const collide: CollisionDetection = (args) => {
  const onEpic = pointerWithin(args).find((c) => String(c.id).startsWith(EPIC_DROP))
  if (onEpic) return [onEpic]
  return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => !String(c.id).startsWith(EPIC_DROP)) })
}

function QuickChip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return <Chip label={label} clickable aria-pressed={on} color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'} onClick={onClick} />
}

function CategoryCounts({ issues, categoryFor }: { issues: Issue[]; categoryFor: (i: Issue) => StatusCategory }) {
  const n = (c: StatusCategory) => sumPoints(issues.filter((i) => categoryFor(i) === c))
  // Light tint, dark tint.
  const chips: [StatusCategory, string, string, string][] = [
    ['todo', 'grey.300', 'grey.700', 'To do'],
    ['in_progress', '#cce0ff', '#09326c', 'In progress'],
  ]
  return (
    <Stack direction="row" spacing={0.5}>
      {chips.map(([c, bg, darkBg, label]) => (
        <Tooltip key={c} title={`${label}: ${formatPoints(n(c))} points`}>
          <Box sx={{ bgcolor: (t) => (t.palette.mode === 'dark' ? darkBg : bg), borderRadius: 5, px: 0.875, fontSize: 12, fontWeight: 600, minWidth: 22, textAlign: 'center', lineHeight: '20px' }}>
            {formatPoints(n(c))}
          </Box>
        </Tooltip>
      ))}
    </Stack>
  )
}

function DropList({ id, children, empty }: { id: string; children: ReactNode; empty: string }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <Box ref={setNodeRef} sx={{ minHeight: 44, bgcolor: isOver ? 'action.selected' : undefined }}>
      {children}
      {empty && (
        <Typography variant="body2" sx={{ color: 'text.secondary', px: 1.5, py: 1.25, border: 1, borderStyle: 'dashed', borderColor: 'divider', m: 1, borderRadius: 1 }}>
          {empty}
        </Typography>
      )}
    </Box>
  )
}

function QuickCreate({ label, onCreate }: { label: string; onCreate: (title: string, typeId: string) => Promise<boolean> }) {
  const { issueTypes } = useWorkspace()
  const types = issueTypes.filter((t) => t.level === 'standard' && !t.archived)
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [typeId, setTypeId] = useState(types.find((t) => t.name === 'Story')?.id ?? types[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  // A second Enter while saving adds nothing.
  const saving = useRef(false)
  if (!open) {
    return (
      <Button startIcon={<AddIcon />} size="small" onClick={() => setOpen(true)} sx={{ m: 0.5 }}>
        {label}
      </Button>
    )
  }
  return (
    <Box
      component="form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!title.trim() || saving.current) return
        saving.current = true
        setBusy(true)
        const ok = await onCreate(title.trim(), typeId)
        saving.current = false
        setBusy(false)
        if (ok) setTitle('')
      }}
      sx={{ display: 'flex', gap: 1, p: 1, alignItems: 'center' }}
    >
      <TextField select value={typeId} onChange={(e) => setTypeId(e.target.value)} slotProps={{ htmlInput: { 'aria-label': 'Issue type' } }}
        sx={{ width: 64, '& .MuiSelect-select': { display: 'flex' } }}>
        {types.map((t) => <MenuItem key={t.id} value={t.id}><TypeIcon type={t} /></MenuItem>)}
      </TextField>
      <TextField autoFocus fullWidth placeholder="What needs to be done?" value={title} onChange={(e) => setTitle(e.target.value)}
        slotProps={{ htmlInput: { 'aria-label': 'New issue summary', maxLength: 255 } }} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
      <Button type="submit" variant="contained" loading={busy}>Create</Button>
      <Button onClick={() => setOpen(false)}>Done</Button>
    </Box>
  )
}

export default function Worklog() {
  const { project, role } = useProject()
  const me = useMe()
  const theme = useTheme()
  const narrow = useMediaQuery(theme.breakpoints.down('md'))
  const { typeById, statusesOf, issueTypes } = useWorkspace()
  const meta = useProjectMeta(project.id)
  const statuses = statusesOf(project.id)
  // Admins and managers place issues; whoever edits proposes and tidies them.
  const plans = can.planIssues(role)
  const canEdit = can.editIssues(role)
  const [issues, setIssues] = useState<Issue[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<WorklogFilter>(EMPTY_WORKLOG_FILTER)
  // "Recently updated" counts back from when the issues were loaded.
  const [now, setNow] = useState(() => Date.now())
  const [panelOpen, setPanelOpen] = useState(readPanel)
  const [epicMenu, setEpicMenu] = useState<{ issues: Issue[]; anchor: HTMLElement } | null>(null)
  // Selected rows (ids), and the last one picked (where a Shift range starts).
  const [selected, setSelected] = useState<string[]>([])
  const [pickedLast, setPickedLast] = useState<string | null>(null)
  const [bulkMenu, setBulkMenu] = useState<HTMLElement | null>(null)
  const listsRef = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState<string[]>([])
  const [dragging, setDragging] = useState<Issue | null>(null)
  const [declining, setDeclining] = useState<Issue[] | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('issues').select(ISSUE_COLUMNS).eq('project_id', project.id).order('rank')
    if (e) return setError(errorMessage(e))
    setIssues((data ?? []) as unknown as Issue[])
    setNow(Date.now())
  }, [project.id])

  useEffect(() => {
    load()
  }, [load])
  useIssueChanges(() => load())

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const all = useMemo(() => issues ?? [], [issues])
  const levelOf = (i: Issue): IssueLevel | undefined => typeById(i.type_id)?.level
  const epics = all.filter((i) => levelOf(i) === 'epic').sort(byRank)
  const openEpics = epics.filter((e) => !isDone(e, statuses))
  const epicById = (id: string | null) => (id ? epics.find((e) => e.id === id) : undefined)
  const categoryFor = (i: Issue) => categoryOf(i, statuses)
  const shown = (i: Issue) => matchesWorklog(i, filter, me.id, now)
  const patchFilter = (p: Partial<WorklogFilter>) => setFilter((f) => ({ ...f, ...p }))
  const epicType = issueTypes.find((x) => x.level === 'epic' && !x.archived)
  const boardOn = featureOn(project, 'board')
  const cyclesOn = featureOn(project, 'cycles')

  // Which list a row is in: Triage holds whatever's proposed (epics too); the
  // Worklog the accepted issues, and those left on a Board or in cycles that
  // were turned off (nowhere else to see them). Sub-tasks go with their parent.
  const listOf = (i: Issue): ListId | null => {
    const level = levelOf(i)
    if (level === 'subtask' || categoryFor(i) === 'done') return null
    if (i.place === 'triage') return 'triage'
    if (level !== 'standard') return null
    if (i.place === 'worklog' || (i.place === 'board' && !boardOn) || (i.place === 'cycle' && !cyclesOn)) return 'worklog'
    return null
  }
  const listIn = (rows: Issue[], list: ListId) => rows.filter((i) => listOf(i) === list).sort(byRank)
  const inList = (list: ListId) => listIn(all, list)

  // Saving several rows at once: shown at once, each saved; on a refusal the
  // page reloads (some may have saved) and says why.
  async function saveEach(patches: Map<string, Partial<Issue>>, shownRows: Issue[], changed: boolean) {
    if (!patches.size) return
    setIssues(shownRows.map((r) => (patches.has(r.id) ? { ...r, ...patches.get(r.id) } : r)))
    setError(null)
    const results = await Promise.all([...patches].map(([id, patch]) => supabase.from('issues').update(patch).eq('id', id)))
    const failed = results.find((r) => r.error)?.error
    if (failed) {
      setError(errorMessage(failed))
      await load()
    } else if (changed) emitIssueChange(patches.size === 1 ? [...patches.keys()][0] : undefined)
  }

  // Move issues (in this order) together into Triage or the Worklog, at
  // `index` among what is there already.
  async function move(group: Issue[], list: ListId, index: number | 'end') {
    if (!group.length) return
    const ids = group.map((i) => i.id)
    const place = (rows: Issue[]) => {
      const rowsIn = listIn(rows, list)
      const others = rowsIn.length - rowsIn.filter((i) => ids.includes(i.id)).length
      return blockRanks(rowsIn, index === 'end' ? others : Math.min(index, others), ids)
    }
    let rows = all
    let ranks = place(rows)
    if (!ranks) {
      // Too close to split: renumber the project, then place them.
      await supabase.rpc('project_rerank', { p_project: project.id })
      const { data } = await supabase.from('issues').select('id, rank').eq('project_id', project.id)
      const fresh = new Map(((data ?? []) as { id: string; rank: number }[]).map((r) => [r.id, r.rank]))
      rows = all.map((i) => ({ ...i, rank: fresh.get(i.id) ?? i.rank }))
      ranks = place(rows)
      if (!ranks) return load()
    }
    const patches = new Map(group.map((i, k) => [i.id, { place: list, cycle_id: null, rank: ranks[k] } as Partial<Issue>]))
    await saveEach(patches, rows, group.some((i) => i.place !== list))
  }

  // On to the Board or a cycle (or back to Triage / the Worklog, at the top).
  async function send(group: Issue[], target: PlaceTarget) {
    if (target.place === 'triage' || target.place === 'worklog') return move(group, target.place, target.place === 'triage' ? 'end' : 0)
    await saveEach(new Map(group.map((i) => [i.id, placePatch(target)])), all, true)
    setSelected((s) => s.filter((id) => !group.some((g) => g.id === id)))
  }

  // Put issues under an epic, or out of theirs (null).
  async function setEpic(group: Issue[], epicId: string | null) {
    const moving = group.filter((i) => i.parent_id !== epicId)
    await saveEach(new Map(moving.map((i) => [i.id, { parent_id: epicId }])), all, true)
  }

  async function createEpic(title: string) {
    if (!epicType) return false
    setError(null)
    const { data, error: e } = await supabase.from('issues')
      .insert({ project_id: project.id, type_id: epicType.id, title }).select(ISSUE_COLUMNS).single()
    if (e || !data) {
      setError(errorMessage(e))
      return false
    }
    setIssues((rows) => [...(rows ?? []), data as unknown as Issue])
    return true
  }

  // Declining deletes (as does deleting an issue: its sub-tasks go with it).
  async function decline() {
    if (!declining) return
    setBusy(true)
    const { error: e } = await supabase.from('issues').delete().in('id', declining.map((i) => i.id))
    setBusy(false)
    if (e) return setError(errorMessage(e))
    const gone = declining.map((i) => i.id)
    setDeclining(null)
    setSelected((s) => s.filter((id) => !gone.includes(id)))
    setIssues((rows) => rows && rows.filter((r) => !gone.includes(r.id)))
    emitIssueChange()
  }

  const openEpicMenu = (group: Issue[], anchor?: HTMLElement | null) => {
    const at = anchor ?? listsRef.current?.querySelector<HTMLElement>(`[data-issue="${group[0].key}"]`)
    if (at) setEpicMenu({ issues: group, anchor: at })
  }

  // The selection: the selected rows the filters show, in list order.
  const listed = LISTS.flatMap(inList)
  const picked = listed.filter((i) => selected.includes(i.id) && shown(i))
  // A selected row acts for the whole selection; any other row for itself.
  const groupOf = (i: Issue) => (picked.length > 1 && picked.some((p) => p.id === i.id) ? picked : [i])
  const pick = (i: Issue, mode: PickMode, order: string[]) => {
    setSelected((cur) => nextSelection(cur, i.id, mode, order, pickedLast))
    setPickedLast(i.id)
  }

  const togglePanel = (open = !panelOpen) => setPanelOpen(open)
  useEffect(() => writePanel(panelOpen), [panelOpen])

  // E opens and closes the Epics panel, as in Jira.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isPlainKey(e, 'escape')) return setSelected([])
      if (!isPlainKey(e, 'e')) return
      e.preventDefault()
      setPanelOpen((was) => !was)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Where a group may go: what every one of them may go to, but where they all are.
  const targetsFor = (group: Issue[]) => {
    if (!meta) return []
    const levels = [...new Set(group.map(levelOf))]
    const level: IssueLevel = levels.includes('epic') ? 'epic' : 'standard'
    return placeTargets(project, meta.cycles, level).filter((t) =>
      !group.every((g) => (t.place === 'cycle' ? g.cycle_id === t.cycleId : g.place === t.place)))
  }

  const flags = useFlagMenu(setError)
  const movesFor = (i: Issue): MoveGroup[] => {
    const group = groupOf(i)
    const many = group.length > 1
    const list = listOf(i)
    const groups: MoveGroup[] = []
    if (plans) {
      groups.push({
        title: many ? `Move ${group.length} issues to` : 'Move to',
        options: targetsFor(group).map((t) => ({ label: t.label, onSelect: () => send(group, t) })),
      })
      if (list) {
        groups.push({
          title: 'Order',
          options: [
            { label: 'Top', onSelect: () => move(group, list, 0) },
            { label: 'Bottom', onSelect: () => move(group, list, 'end') },
          ],
        })
      }
    }
    if (canEdit && levelOf(i) === 'standard') {
      const hasEpic = group.some((g) => !!g.parent_id)
      groups.push({
        title: 'Epic',
        options: [
          { label: hasEpic ? 'Change epic…' : 'Add to epic…', onSelect: () => openEpicMenu(group) },
          ...(hasEpic ? [{ label: 'Remove from epic', onSelect: () => setEpic(group, null) }] : []),
        ],
      })
    }
    if (canEdit) groups.push(flags.group(i))
    if (plans && group.every((g) => g.place === 'triage')) {
      groups.push({ title: 'Triage', options: [{ label: many ? `Decline ${group.length} issues…` : 'Decline…', onSelect: () => setDeclining(group) }] })
    }
    return groups
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null)
    const issue = all.find((i) => i.id === e.active.id)
    if (!issue || !e.over) return
    // Dragging a selected row takes the whole selection with it.
    const group = groupOf(issue)
    const overId = String(e.over.id)
    if (overId.startsWith(EPIC_DROP)) {
      const epic = overId.slice(EPIC_DROP.length)
      setEpic(group.filter((g) => levelOf(g) === 'standard'), epic === NO_EPIC ? null : epic)
      return
    }
    if (overId.startsWith('list:')) {
      const target = overId.slice(5) as ListId
      move(group, target, target === 'worklog' ? 0 : 'end')
      return
    }
    const over = all.find((i) => i.id === overId)
    const overList = over && listOf(over)
    if (!over || !overList || group.some((g) => g.id === over.id)) return
    const list = inList(overList)
    const others = list.filter((i) => !group.some((g) => g.id === i.id))
    // Down the same list it lands after the row it's over; else before it.
    const down = listOf(issue) === overList && list.indexOf(issue) < list.indexOf(over)
    move(group, overList, others.indexOf(over) + (down ? 1 : 0))
  }

  async function quickCreate(list: ListId, title: string, typeId: string) {
    const last = inList(list).at(-1)
    const { data, error: e } = await supabase.from('issues')
      .insert({ project_id: project.id, type_id: typeId, title, place: list, ...(last ? { rank: last.rank + 1 } : {}) })
      .select(ISSUE_COLUMNS).single()
    if (e || !data) {
      setError(errorMessage(e))
      return false
    }
    setIssues((rows) => [...(rows ?? []), data as unknown as Issue])
    return true
  }

  if (!issues || !meta) return <Loading />

  const epicChip = (i: Issue) => {
    const epic = epicById(i.parent_id)
    return epic ? <EpicLozenge epic={epic} onClick={canEdit ? (anchor) => openEpicMenu([i], anchor) : undefined} /> : null
  }
  // A row's extra: its epic, and where it is when that's not this list (a
  // Board or cycles turned off).
  const extraOf = (i: Issue) => {
    const away = i.place === 'board' || i.place === 'cycle'
    return (
      <>
        {away && <Chip size="small" variant="outlined" label={`${placeName(i, meta.cycles)} (off)`} sx={{ height: 20 }} />}
        {epicChip(i)}
      </>
    )
  }

  const section = (list: ListId) => {
    const rows = inList(list)
    const visible = rows.filter(shown)
    const open = !collapsed.includes(list)
    const triage = list === 'triage'
    const empty = rows.length
      ? visible.length ? '' : 'No issues here match the filters.'
      : triage
        ? 'Nothing waiting. What members add lands here for an admin or manager to accept.'
        : 'The worklog is empty.'
    return (
      <Paper key={list} variant="outlined" sx={{ mb: 2, overflow: 'hidden' }} data-list={PLACE_LABELS[list]}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 1, py: 1, bgcolor: 'background.subtle', flexWrap: 'wrap', rowGap: 0.5 }}>
          <IconButton size="small" aria-label={open ? 'Collapse' : 'Expand'} onClick={() => setCollapsed((c) => (open ? [...c, list] : c.filter((x) => x !== list)))}>
            {open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
          </IconButton>
          <Typography variant="subtitle2">{PLACE_LABELS[list]}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            ({rows.length} issue{rows.length === 1 ? '' : 's'})
          </Typography>
          {triage && rows.length > 0 && plans && (
            <Typography variant="body2" sx={{ color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}>
              · accept by moving to the worklog, the board or a cycle
            </Typography>
          )}
          <Box sx={{ flexGrow: 1 }} />
          <CategoryCounts issues={rows} categoryFor={categoryFor} />
        </Stack>
        {open && (
          <>
            <SortableContext items={visible.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <DropList id={listDropId(list)} empty={empty}>
                {visible.map((i) => (
                  <WorklogRow key={i.id} issue={i} moves={movesFor(i)} draggable={plans} extra={extraOf(i)}
                    selected={selected.includes(i.id)} onPick={plans ? (mode) => pick(i, mode, visible.map((v) => v.id)) : undefined} />
                ))}
              </DropList>
            </SortableContext>
            {(triage ? canEdit : plans) && (
              <QuickCreate label={triage ? 'Propose an issue' : 'Create issue'} onCreate={(title, typeId) => quickCreate(list, title, typeId)} />
            )}
          </>
        )}
      </Paper>
    )
  }

  const assignees = [...new Set(listed.map((i) => i.assignee_id ?? 'none'))]
  const filtered = worklogFiltered(filter)
  const plannable = all.filter((i) => levelOf(i) === 'standard')
  const panel = (
    <EpicsPanel epics={epics} issues={plannable} statuses={statuses} selected={filter.epic}
      withoutEpic={listed.filter((i) => levelOf(i) === 'standard' && !i.parent_id).length}
      onSelect={(epic) => { patchFilter({ epic }); if (narrow) togglePanel(false) }}
      onClose={() => togglePanel(false)} onCreate={canEdit && epicType ? createEpic : undefined}
      onOpenEpic={() => narrow && togglePanel(false)} />
  )
  const bulkTargets = targetsFor(picked)
  const onward = [boardOn && { to: 'board', label: 'Board' }, cyclesOn && { to: 'cycles', label: 'Cycles' }]
    .filter((x): x is { to: string; label: string } => !!x)

  return (
    <Box>
      <Stack direction="row" spacing={1.5} sx={{ mb: 2, flexWrap: 'wrap', rowGap: 1, alignItems: 'center' }}>
        <TextField placeholder="Search the worklog" value={filter.text} onChange={(e) => patchFilter({ text: e.target.value })}
          slotProps={{ htmlInput: { 'aria-label': 'Search the worklog' } }} sx={{ width: { xs: '100%', sm: 240 }, bgcolor: 'background.paper' }} />
        <AssigneeFilter assignees={assignees} value={filter.people} onChange={(people) => patchFilter({ people })} />
        <QuickChip label="Only my issues" on={filter.mine} onClick={() => patchFilter({ mine: !filter.mine })} />
        <QuickChip label="Recently updated" on={filter.recent} onClick={() => { setNow(Date.now()); patchFilter({ recent: !filter.recent }) }} />
        {(filter.flagged || listed.some((i) => i.flag_reason)) && (
          <QuickChip label="Flagged" on={filter.flagged} onClick={() => patchFilter({ flagged: !filter.flagged })} />
        )}
        {filter.epic && (
          <Chip label={filter.epic === NO_EPIC ? 'Without epic' : `Epic: ${epicById(filter.epic)?.title ?? '…'}`} color="primary"
            onDelete={() => patchFilter({ epic: '' })} sx={{ maxWidth: 240 }} />
        )}
        {filtered && <Button size="small" onClick={() => setFilter(EMPTY_WORKLOG_FILTER)}>Clear filters</Button>}
        <Box sx={{ flexGrow: 1 }} />
        {onward.length > 0 && (
          <Typography variant="body2" sx={{ color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}>
            Planned work is on the{' '}
            {onward.map((o, k) => (
              <span key={o.to}>{k > 0 && ' and '}<Link to={`/projects/${project.key}/${o.to}`}>{o.label.toLowerCase()}</Link></span>
            ))}
          </Typography>
        )}
        <Tooltip title={`${panelOpen ? 'Hide' : 'Show'} the epics panel (E)`}>
          <Button size="small" variant={panelOpen ? 'contained' : 'outlined'} startIcon={<ViewSidebarOutlinedIcon sx={{ transform: 'scaleX(-1)' }} />}
            aria-pressed={panelOpen} aria-keyshortcuts="E" onClick={() => togglePanel()}>
            Epics
          </Button>
        </Tooltip>
      </Stack>
      {error && <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>{error}</Alert>}
      <DndContext sensors={sensors} collisionDetection={collide}
        onDragStart={(e) => setDragging(all.find((i) => i.id === e.active.id) ?? null)} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start' }}>
          {panelOpen && !narrow && (
            <Box sx={{ width: 264, flexShrink: 0, position: 'sticky', top: 80, maxHeight: 'calc(100vh - 96px)', overflowY: 'auto' }}>
              {panel}
            </Box>
          )}
          <Box ref={listsRef} data-selecting={picked.length > 0} sx={{ flexGrow: 1, minWidth: 0 }}>
            {plans && picked.length > 0 && (
              <Paper elevation={3} role="toolbar" aria-label="Selected issues"
                sx={{ position: 'sticky', top: { xs: 64, sm: 72 }, zIndex: 3, mb: 1.5, px: 1.5, py: 0.5, display: 'flex', alignItems: 'center',
                  gap: 1, flexWrap: 'wrap' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {picked.length} issue{picked.length === 1 ? '' : 's'} selected
                </Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>· {formatPoints(sumPoints(picked))} points</Typography>
                <Box sx={{ flexGrow: 1 }} />
                <Button size="small" startIcon={<DriveFileMoveOutlinedIcon />} disabled={!bulkTargets.length} onClick={(e) => setBulkMenu(e.currentTarget)}>
                  Move to
                </Button>
                {picked.every((i) => levelOf(i) === 'standard') && (
                  <Button size="small" startIcon={<BoltIcon />} onClick={(e) => openEpicMenu(picked, e.currentTarget)}>Epic</Button>
                )}
                {picked.every((i) => i.place === 'triage') && (
                  <Button size="small" color="error" startIcon={<DeleteOutlineIcon />} onClick={() => setDeclining(picked)}>Decline</Button>
                )}
                <Tooltip title="Clear the selection (Esc)">
                  <IconButton size="small" aria-label="Clear the selection" onClick={() => setSelected([])}><CloseIcon fontSize="small" /></IconButton>
                </Tooltip>
              </Paper>
            )}
            {LISTS.map(section)}
          </Box>
        </Box>
        <DragOverlay>
          {dragging && (
            <Box sx={{ position: 'relative' }}>
              <WorklogRow issue={dragging} moves={[]} overlay extra={epicChip(dragging)} />
              {groupOf(dragging).length > 1 && (
                <Chip size="small" color="primary" label={`${groupOf(dragging).length} issues`}
                  sx={{ position: 'absolute', top: -10, right: -6, fontWeight: 700 }} />
              )}
            </Box>
          )}
        </DragOverlay>
      </DndContext>
      {narrow && (
        <Drawer anchor="left" open={panelOpen} onClose={() => togglePanel(false)}
          slotProps={{ paper: { sx: { width: 'min(320px, 88vw)', p: 1, pt: 'calc(8px + env(safe-area-inset-top))', bgcolor: 'background.default' } } }}>
          {panel}
        </Drawer>
      )}
      <EpicMenu anchor={epicMenu?.anchor ?? null} target={epicMenu ? epicTargetOf(epicMenu.issues) : null} epics={openEpics}
        onPick={(epicId) => epicMenu && setEpic(epicMenu.issues, epicId)} onClose={() => setEpicMenu(null)} />
      <Menu anchorEl={bulkMenu} open={!!bulkMenu} onClose={() => setBulkMenu(null)}
        slotProps={{ list: { 'aria-label': `Move ${picked.length} issues to`, dense: true } }}>
        {bulkTargets.map((t) => (
          <MenuItem key={t.key} onClick={() => { setBulkMenu(null); send(picked, t) }}>{t.label}</MenuItem>
        ))}
      </Menu>
      <ConfirmDialog open={!!declining} title={declining && declining.length > 1 ? `Decline ${declining.length} issues?` : `Decline ${declining?.[0]?.key}?`}
        confirmLabel="Decline" destructive busy={busy}
        message="Declined issues are deleted, with their sub-tasks, comments and history. This can't be undone."
        onConfirm={decline} onClose={() => setDeclining(null)} />
      {flags.dialog}
    </Box>
  )
}
