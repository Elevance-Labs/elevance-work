// The worklog: Triage (what's been proposed) above the Worklog (accepted,
// waiting to be planned), with the current and upcoming cycles between them
// when Cycles are on (their open issues), each in rank order. Admins and managers accept or
// decline what's in Triage, order the worklog, and push issues on to the
// Board or a cycle, by dragging, each row's menu, or a selection's bar;
// everyone who edits proposes issues to Triage or adds them to the Worklog
// (issues_guard). The board's filters narrow every list, kept in the address;
// the Epics panel (as Jira's) filters by epic (the Filter button's Parent), and a row joins an epic by its chip, its menu, or being
// dropped on the epic in the panel. A click opens a row; rows can be
// selected (checkbox, Cmd/Ctrl or Shift-click) and moved together.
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
import { supabase } from '../../lib/supabase'
import { can } from '../../lib/permissions'
import { PLACE_LABELS, errorMessage, formatDate, formatPoints } from '../../lib/constants'
import { ISSUE_COLUMNS, byRank, categoryOf, isDone, peopleOn, sumPoints, waitsIn } from '../../lib/issues'
import { NO_VALUE } from '../../lib/filters'
import { boardViewFromParams, boardViewToParams, isNarrowed, viewMatcher, type BoardView, type BoardFilter as BoardFields } from '../../lib/boardFilter'
import { fetchAll } from '../../lib/paging'
import { isPlainKey } from '../../lib/search'
import { featureOn } from '../../lib/projectFeatures'
import { openCycles, placeKey, placeName, placePatch, placeTargets, type PlaceTarget } from '../../lib/cycles'
import {
  NO_EPIC,
  blockRanks,
  epicDropId,
  epicTargetOf,
  nextSelection,
  type PickMode,
} from '../../lib/worklog'
import type { Issue, IssueLevel, Profile, StatusCategory } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { useProjectMeta } from '../../workspace/useProjectMeta'
import { emitIssueChange, useIssueChanges } from '../../workspace/issueEvents'
import { ConfirmDialog, Loading } from '../../components/common'
import { WorklogRow, type MoveGroup } from '../../components/IssueCard'
import { useClosing } from '../../components/issue/closing'
import { useFlagMenu } from '../../components/issue/flagging'
import { useAssignable, useOwning, type WithOwner } from '../../components/issue/owning'
import { useUnplanning } from '../../components/issue/unplanning'
import { PersonPicker } from '../../components/pickers'
import PeopleFilter from '../../components/PeopleFilter'
import BoardFilter from '../../components/board/BoardFilter'
import ProjectFilters from '../../components/board/ProjectFilters'
import { useDraft } from '../../components/issuelist/useDraft'
import { useAddress, withParam } from '../../components/useAddress'
import { EpicLozenge, EpicMenu, EpicsPanel } from '../../components/worklog/Epics'
import { TypeIcon } from '../../components/IssueBits'
import { FILLS_SCREEN, stickyHead } from '../../components/layoutContext'
import { useProject } from './projectContext'

/** A list on the page, named as placeKey names where its issues are. */
type ListId = 'triage' | 'worklog' | `cycle:${string}`
const cycleOf = (list: ListId) => (list.startsWith('cycle:') ? list.slice(6) : null)
/** The issue write that puts it in a list. */
const listPatch = (list: ListId): Pick<Issue, 'place' | 'cycle_id'> => {
  const cycle = cycleOf(list)
  return cycle ? { place: 'cycle', cycle_id: cycle } : { place: list as 'triage' | 'worklog', cycle_id: null }
}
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

// Effort by status category; one count where nothing has a status (Triage, the Worklog).
function CategoryCounts({ issues, categoryFor, waiting }: { issues: Issue[]; categoryFor: (i: Issue) => StatusCategory; waiting: boolean }) {
  const n = (c: StatusCategory) => sumPoints(issues.filter((i) => categoryFor(i) === c))
  // Light tint, dark tint.
  const chips: [StatusCategory, string, string, string][] = [
    ['todo', 'grey.300', 'grey.700', 'To do'],
    ['in_progress', '#cce0ff', '#09326c', 'In progress'],
  ]
  return (
    <Stack direction="row" spacing={0.5}>
      {chips.slice(0, waiting ? 1 : 2).map(([c, bg, darkBg, label]) => (
        <Tooltip key={c} title={`${waiting ? '' : `${label}: `}${formatPoints(n(c))} effort`}>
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

function QuickCreate({ label, owners, onCreate }: {
  label: string
  // In a cycle an issue needs an owner: who may be.
  owners?: Profile[]
  onCreate: (title: string, typeId: string, owner: string | null) => Promise<boolean>
}) {
  const { issueTypes } = useWorkspace()
  const types = issueTypes.filter((t) => t.level === 'standard' && !t.archived)
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [typeId, setTypeId] = useState(types.find((t) => t.name === 'Story')?.id ?? types[0]?.id ?? '')
  // Kept for the next one.
  const [owner, setOwner] = useState<string | null>(null)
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
        if (!title.trim() || saving.current || (owners && !owner)) return
        saving.current = true
        setBusy(true)
        const ok = await onCreate(title.trim(), typeId, owners ? owner : null)
        saving.current = false
        setBusy(false)
        if (ok) setTitle('')
      }}
      sx={{ display: 'flex', flexWrap: { xs: 'wrap', sm: 'nowrap' }, gap: 1, p: 1, alignItems: 'center' }}
    >
      <TextField select value={typeId} onChange={(e) => setTypeId(e.target.value)} slotProps={{ htmlInput: { 'aria-label': 'Issue type' } }}
        sx={{ width: 64, '& .MuiSelect-select': { display: 'flex' } }}>
        {types.map((t) => <MenuItem key={t.id} value={t.id}><TypeIcon type={t} /></MenuItem>)}
      </TextField>
      <TextField autoFocus placeholder="What needs to be done?" value={title} onChange={(e) => setTitle(e.target.value)} sx={{ flex: 1, minWidth: 160 }}
        slotProps={{ htmlInput: { 'aria-label': 'New issue summary', maxLength: 255 } }} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
      {owners && (
        <Box sx={{ width: { xs: '100%', sm: 200 }, flexShrink: 0 }}>
          <PersonPicker label="Owner" value={owner} options={owners} noneLabel="No owner" required onChange={setOwner} />
        </Box>
      )}
      <Button type="submit" variant="contained" loading={busy}>Create</Button>
      <Button onClick={() => setOpen(false)}>Done</Button>
    </Box>
  )
}

export default function Worklog() {
  const { project, role } = useProject()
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
  // The filters are in the address; the search box is ahead of it while typing.
  const [params, changeAddress] = useAddress()
  const asked = useMemo(() => boardViewFromParams(params), [params])
  const setView = (patch: (v: BoardView) => Partial<BoardView>) => changeAddress((now) => {
    const view = boardViewFromParams(now)
    return boardViewToParams({ ...view, ...patch(view) }, now)
  })
  const [words, setWords] = useDraft(asked.text, (text) => setView(() => ({ text })))
  const filter = { ...asked, text: words }
  const openSaved = (id: string | null, to?: BoardFields) => {
    if (to) setView(() => ({ fields: to }))
    changeAddress((now) => withParam(now, 'saved', id ?? ''))
  }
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
  const unplanning = useUnplanning()
  const owning = useOwning(project)
  const people = useAssignable(project)

  const load = useCallback(async () => {
    // Every issue, however many: one request stops at 1,000, and would leave lists short unsaid.
    const { data, error: e } = await fetchAll<Issue>((from, to) =>
      supabase.from('issues').select(ISSUE_COLUMNS).eq('project_id', project.id).order('id').range(from, to))
    if (e) return setError(errorMessage(e))
    setIssues(data)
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
  const byId = useMemo(() => new Map(all.map((i) => [i.id, i])), [all])
  const find = (id: string) => byId.get(id)
  const shown = viewMatcher(filter, find, meta?.fields ?? [])
  const epicType = issueTypes.find((x) => x.level === 'epic' && !x.archived)
  const boardOn = featureOn(project, 'board')
  const cyclesOn = featureOn(project, 'cycles')
  const cycles = cyclesOn && meta ? openCycles(meta.cycles) : []
  const lists: ListId[] = ['triage', ...cycles.map((c): ListId => `cycle:${c.id}`), 'worklog']

  // Which list a row is in: Triage holds whatever's proposed (epics too); a
  // cycle its issues that aren't done (the Cycles tab has them all); the
  // Worklog the accepted issues, and those left on a Board or in cycles that
  // were turned off (nowhere else to see them). Sub-tasks go with their parent.
  const listOf = (i: Issue): ListId | null => {
    const level = levelOf(i)
    if (level === 'subtask' || categoryFor(i) === 'done') return null
    if (i.place === 'triage') return 'triage'
    if (level !== 'standard') return null
    if (cycles.some((c) => c.id === i.cycle_id)) return `cycle:${i.cycle_id}`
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

  // Move issues (in this order) together into one of the lists, at
  // `index` among what is there already (asking first if started work would
  // lose its status, or who owns what's planned without an owner).
  function move(group: Issue[], list: ListId, index: number | 'end') {
    unplanning.ask(group, listPatch(list).place, () =>
      owning.ask(group, listPatch(list), (withOwner) => place(group, list, index, withOwner)))
  }

  async function place(group: Issue[], list: ListId, index: number | 'end', withOwner: WithOwner) {
    if (!group.length) return
    const ids = group.map((i) => i.id)
    const ranksIn = (rows: Issue[]) => {
      const rowsIn = listIn(rows, list)
      const others = rowsIn.length - rowsIn.filter((i) => ids.includes(i.id)).length
      return blockRanks(rowsIn, index === 'end' ? others : Math.min(index, others), ids)
    }
    let rows = all
    let ranks = ranksIn(rows)
    if (!ranks) {
      // Too close to split: renumber the project, then place them.
      await supabase.rpc('project_rerank', { p_project: project.id })
      const { data } = await fetchAll<Pick<Issue, 'id' | 'rank'>>((from, to) =>
        supabase.from('issues').select('id, rank').eq('project_id', project.id).order('id').range(from, to))
      const fresh = new Map((data ?? []).map((r) => [r.id, r.rank]))
      rows = all.map((i) => ({ ...i, rank: fresh.get(i.id) ?? i.rank }))
      ranks = ranksIn(rows)
      if (!ranks) return load()
    }
    const patches = new Map(group.map((i, k) => [i.id, { ...listPatch(list), ...withOwner(i), rank: ranks[k] } as Partial<Issue>]))
    await saveEach(patches, rows, group.some((i) => placeKey(i) !== list))
  }

  // On to the Board or a cycle (or back to Triage / the Worklog, at the top).
  function send(group: Issue[], target: PlaceTarget) {
    if (target.place === 'triage' || target.place === 'worklog') return move(group, target.place, target.place === 'triage' ? 'end' : 0)
    owning.ask(group, placePatch(target), async (withOwner) => {
      await saveEach(new Map(group.map((i) => [i.id, { ...placePatch(target), ...withOwner(i) }])), all, true)
      // On the Board they're off this page; in a cycle they're still here.
      if (target.place === 'board') setSelected((s) => s.filter((id) => !group.some((g) => g.id === id)))
    })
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
  const listed = lists.flatMap(inList)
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

  const closing = useClosing((i) => all.filter((c) => c.parent_id === i.id))
  const flags = useFlagMenu(setError)
  const doneStatuses = statuses.filter((s) => s.category === 'done')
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
    // Not to be done after all, or done without being planned.
    if (plans && group.every((g) => g.place === 'worklog')) {
      groups.push({
        title: many ? `Close ${group.length} issues as` : 'Close as',
        options: doneStatuses.map((s) => ({
          label: s.name,
          onSelect: () => closing.ask(group, s.id, () => saveEach(new Map(group.map((g) => [g.id, { status_id: s.id }])), all, true)),
        })),
      })
    }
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

  async function quickCreate(list: ListId, title: string, typeId: string, owner: string | null) {
    const last = inList(list).at(-1)
    const { data, error: e } = await supabase.from('issues')
      .insert({ project_id: project.id, type_id: typeId, title, ...listPatch(list), ...(owner && { assignee_id: owner }), ...(last ? { rank: last.rank + 1 } : {}) })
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
    const away = listOf(i) === 'worklog' && i.place !== 'worklog'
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
    const cycle = cycles.find((c) => c.id === cycleOf(list))
    const name = cycle?.name ?? PLACE_LABELS[triage ? 'triage' : 'worklog']
    const done = cycle ? all.filter((i) => i.cycle_id === cycle.id && levelOf(i) === 'standard' && categoryFor(i) === 'done').length : 0
    const empty = rows.length
      ? visible.length ? '' : 'No issues here match the filters.'
      : triage
        ? 'Nothing waiting. What members propose lands here for an admin or manager to accept.'
        : cycle
          ? done ? 'Everything in this cycle is done.' : `Nothing planned yet.${plans ? ' Drag issues here.' : ''}`
          : 'The worklog is empty.'
    return (
      <Paper key={list} variant="outlined" sx={{ mb: 2, overflow: 'clip' }} data-list={name}>
        <Stack direction="row" spacing={1} sx={{ ...stickyHead, alignItems: 'center', px: 1, py: 1, bgcolor: 'background.subtle', flexWrap: 'wrap', rowGap: 0.5,
          ...(open && { borderBottom: 1, borderColor: 'divider' }),
          // Under the selection's bar while there is one (on a phone the bar wraps, so it has the top to itself).
          ...(plans && picked.length > 0 && { position: { xs: 'static', md: 'sticky' }, top: 'calc(var(--page-top) + 50px)' }) }}>
          <IconButton size="small" aria-label={open ? 'Collapse' : 'Expand'} onClick={() => setCollapsed((c) => (open ? [...c, list] : c.filter((x) => x !== list)))}>
            {open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
          </IconButton>
          {cycle ? (
            <>
              <Typography variant="subtitle2" component={Link} to={`/projects/${project.key}/cycles?cycle=${cycle.number}`}
                sx={{ color: 'inherit', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>
                {name}
              </Typography>
              <Chip size="small" label={cycle.state === 'current' ? 'Current' : 'Upcoming'} color={cycle.state === 'current' ? 'primary' : 'default'}
                variant="outlined" sx={{ height: 20 }} />
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {formatDate(cycle.start_date, false)} – {formatDate(cycle.end_date, false)}
              </Typography>
            </>
          ) : <Typography variant="subtitle2">{name}</Typography>}
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            ({rows.length} {cycle ? 'open ' : ''}issue{rows.length === 1 ? '' : 's'}{done > 0 && `, ${done} done`})
          </Typography>
          {triage && rows.length > 0 && plans && (
            <Typography variant="body2" sx={{ color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}>
              · accept by moving to the worklog, the board or a cycle
            </Typography>
          )}
          <Box sx={{ flexGrow: 1 }} />
          <CategoryCounts issues={rows} categoryFor={categoryFor} waiting={!cycle && rows.every((i) => waitsIn(i.place))} />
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
            {(cycle ? plans : canEdit) && (
              <QuickCreate label={triage ? 'Propose an issue' : 'Create issue'} owners={cycle ? people : undefined}
                onCreate={(title, typeId, owner) => quickCreate(list, title, typeId, owner)} />
            )}
          </>
        )}
      </Paper>
    )
  }

  const onIt = [...new Set([...listed.flatMap(peopleOn), ...filter.people])]
  // Only a cycle's issues (and those left on a Board that's off) have a status, never a done one here (a saved filter may ask for one: to untick it).
  const offered = listed.some((i) => !waitsIn(i.place)) || filter.fields.status?.length 
    ? statuses.filter((s) => s.category !== 'done' || filter.fields.status?.includes(s.id)) : []
  // The Epics panel's choice is the Filter button's Parent.
  const parents = filter.fields.parent ?? []
  const oneEpic = parents.length === 1 ? (parents[0] === NO_VALUE ? 'Without epic' : `Epic: ${epicById(parents[0])?.title ?? '…'}`) : null
  const filterToEpic = (epic: string) =>
    setView((v) => ({ fields: { ...v.fields, parent: epic ? [epic === NO_EPIC ? NO_VALUE : epic] : [] } }))
  const plannable = all.filter((i) => levelOf(i) === 'standard')
  const panel = (
    <EpicsPanel epics={epics} issues={plannable} statuses={statuses} selected={parents.map((id) => (id === NO_VALUE ? NO_EPIC : id))}
      withoutEpic={listed.filter((i) => levelOf(i) === 'standard' && !i.parent_id).length}
      onSelect={(epic) => { filterToEpic(epic); if (narrow) togglePanel(false) }}
      onClose={() => togglePanel(false)} onCreate={canEdit && epicType ? createEpic : undefined}
      onOpenEpic={() => narrow && togglePanel(false)} />
  )
  const bulkTargets = targetsFor(picked)

  return (
    <Box>
      <Stack direction="row" spacing={1.5} sx={{ mb: 2, flexWrap: 'wrap', rowGap: 1, alignItems: 'center' }}>
        <TextField placeholder="Search the worklog" value={filter.text} onChange={(e) => setWords(e.target.value)}
          slotProps={{ htmlInput: { 'aria-label': 'Search the worklog' } }} sx={{ width: { xs: '100%', sm: 240 }, bgcolor: 'background.paper' }} />
        <PeopleFilter ids={onIt} value={filter.people} onChange={(ids) => setView(() => ({ people: ids }))} />
        <BoardFilter issues={listed} shown={listed.filter(shown).length} statuses={offered} find={find} value={filter.fields}
          onChange={(next) => setView((v) => ({ fields: next(v.fields) }))} />
        <ProjectFilters value={filter.fields} savedId={params.get('saved')} onOpen={openSaved} />
        {(filter.flagged || listed.some((i) => i.flag_reason)) && (
          <Chip label="Flagged" clickable color={filter.flagged ? 'primary' : 'default'} variant={filter.flagged ? 'filled' : 'outlined'}
            aria-pressed={filter.flagged} onClick={() => setView((v) => ({ flagged: !v.flagged }))} />
        )}
        {oneEpic && <Chip label={oneEpic} color="primary" onDelete={() => filterToEpic('')} sx={{ maxWidth: 240 }} />}
        {isNarrowed(filter) && <Button size="small" onClick={() => { setWords(''); setView(() => ({ text: '', people: [], flagged: false })); openSaved(null, {}) }}>Clear filters</Button>}
        <Box sx={{ flexGrow: 1 }} />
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
            <Box sx={{ width: 264, flexShrink: 0, position: 'sticky', top: 'calc(var(--page-top) + 16px)', maxHeight: 'calc(100vh - 96px)', overflowY: 'auto',
              // Below the project's header and tabs.
              [FILLS_SCREEN]: { maxHeight: 'calc(100dvh - 220px)' } }}>
              {panel}
            </Box>
          )}
          <Box ref={listsRef} data-selecting={picked.length > 0} sx={{ flexGrow: 1, minWidth: 0 }}>
            {plans && picked.length > 0 && (
              <Paper elevation={3} role="toolbar" aria-label="Selected issues"
                sx={{ position: 'sticky', top: 'calc(var(--page-top) + 8px)', zIndex: 3, mb: 1.5, px: 1.5, py: 0.5, display: 'flex', alignItems: 'center',
                  gap: 1, flexWrap: 'wrap' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {picked.length} issue{picked.length === 1 ? '' : 's'} selected
                </Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>· {formatPoints(sumPoints(picked))} effort</Typography>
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
            {lists.map(section)}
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
      {closing.dialog}
      {flags.dialog}
      {unplanning.dialog}
      {owning.dialog}
    </Box>
  )
}
