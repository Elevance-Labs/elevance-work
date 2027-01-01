// One issue, everything about it: the issue dialog (?issue=KEY) and the
// /browse/KEY page both render this. Each field saves as it changes; the
// database checks every write (issues_guard) and the view shows its answer.
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  Divider,
  Fab,
  Grid,
  IconButton,
  Link as MuiLink,
  ListItemIcon,
  Menu,
  MenuItem,
  Popover,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import AddLinkIcon from '@mui/icons-material/AddLink'
import AttachFileIcon from '@mui/icons-material/AttachFile'
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined'
import CheckIcon from '@mui/icons-material/Check'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined'
import CloseIcon from '@mui/icons-material/Close'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import DriveFileMoveOutlinedIcon from '@mui/icons-material/DriveFileMoveOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import LanguageIcon from '@mui/icons-material/Language'
import LinkIcon from '@mui/icons-material/Link'
import MoreHorizIcon from '@mui/icons-material/MoreHoriz'
import OpenInFullIcon from '@mui/icons-material/OpenInFull'
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined'
import VisibilityIcon from '@mui/icons-material/Visibility'
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined'
import WebAssetOutlinedIcon from '@mui/icons-material/WebAssetOutlined'
import { useMe } from '../../auth/AuthProvider'
import { useNotifications } from '../../workspace/notifications'
import { supabase } from '../../lib/supabase'
import { assignable, can, roleIn } from '../../lib/permissions'
import { errorMessage, formatDayTime, timeAgo } from '../../lib/constants'
import { ISSUE_COLUMNS, ISSUE_DETAIL_COLUMNS, issuePath, parentLevelFor, waitsIn, type IssueWrite } from '../../lib/issues'
import { isBlankHtml, sanitizeHtml } from '../../lib/richText'
import { featureOn } from '../../lib/projectFeatures'
import { escapeTo } from '../../lib/search'
import { clearDraft, draftKey, readDraft, writeDraft } from '../../lib/drafts'
import type {
  Attachment, Comment, CommentReaction, CustomValues, DevLink, Doc, Issue, IssueDetail, IssueEvent, IssueLink, IssueViewMode, Profile, WebLink,
} from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { useProjectMeta } from '../../workspace/useProjectMeta'
import { needsOwner, placeKey, placeName, placePatch, placeTargets } from '../../lib/cycles'
import { allowedStatuses } from '../../lib/workflow'
import { emitIssueChange } from '../../workspace/issueEvents'
import { ConfirmDialog, Loading, Section } from '../common'
import { CustomFieldInput, CustomFieldValue } from '../CustomFields'
import { fieldsFor } from '../../lib/fields'
import DocsList from '../DocsList'
import TodoList from '../TodoList'
import { FILLS_SCREEN, useLayout } from '../layoutContext'
import { IssueAges, ProjectAvatar, TypeIcon } from '../IssueBits'
import { IssuePicker, LabelsInput, PeoplePicker, PersonPicker, PrioritySelect, StatusSelect } from '../pickers'
import { RichTextEditor } from '../RichText'
import LongText from '../LongText'
import Attachments from './Attachments'
import Development from './Development'
import IssueTestCases from './TestCases'
import Comments from './Comments'
import { FlagButton, FlagDialog } from './Flag'
import History from './History'
import WaitingStatus from './WaitingStatus'
import MoveDialog from './MoveDialog'
import ReleaseField from './ReleaseField'
import { useClosing } from './closing'
import { useUnplanning } from './unplanning'
import { Children, Links, type LinkedIssue } from './Relations'
import WebLinks from './WebLinks'

/** The sections that fold away while empty, each with its quick-add button. */
type QuickAdd = 'children' | 'links' | 'tests' | 'attach' | 'web' | 'docs' | 'todos'
interface QuickButton {
  key: QuickAdd
  label: string
  icon: ReactNode
  onClick?: () => void
  // Opens a file input by its id, as a label does (the browser allows a file picker only from a click).
  htmlFor?: string
}

interface Loaded {
  issue: IssueDetail
  parent: Issue | null
  children: Issue[]
  links: LinkedIssue[]
  attachments: Attachment[]
  webLinks: WebLink[]
  devLinks: DevLink[]
  docs: Doc[]
  comments: Comment[]
  reactions: CommentReaction[]
  events: IssueEvent[]
  watchers: string[]
}

async function loadIssue(key: string): Promise<Loaded | null> {
  const { data } = await supabase.from('issues').select(ISSUE_DETAIL_COLUMNS).eq('key', key).maybeSingle()
  if (!data) return null
  const issue = data as unknown as IssueDetail
  const [parent, children, out, inn, attachments, docs, comments, reactions, events, watchers, devLinks, webLinks] = await Promise.all([
    issue.parent_id ? supabase.from('issues').select(ISSUE_COLUMNS).eq('id', issue.parent_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('issues').select(ISSUE_COLUMNS).eq('parent_id', issue.id),
    supabase.from('issue_links').select('*').eq('source_id', issue.id),
    supabase.from('issue_links').select('*').eq('target_id', issue.id),
    supabase.from('attachments').select('*').eq('issue_id', issue.id).order('created_at'),
    supabase.from('documents').select('*').eq('issue_id', issue.id).order('created_at', { ascending: false }),
    supabase.from('comments').select('*').eq('issue_id', issue.id).order('created_at'),
    supabase.from('comment_reactions').select('*').eq('issue_id', issue.id).order('created_at'),
    supabase.from('issue_events').select('*').eq('issue_id', issue.id).order('created_at'),
    supabase.from('issue_watchers').select('profile_id').eq('issue_id', issue.id),
    supabase.from('issue_dev_links').select('*').eq('issue_id', issue.id),
    supabase.from('issue_web_links').select('*').eq('issue_id', issue.id).order('created_at'),
  ])
  const linkRows = [...((out.data ?? []) as IssueLink[]), ...((inn.data ?? []) as IssueLink[])]
  const otherIds = [...new Set(linkRows.map((l) => (l.source_id === issue.id ? l.target_id : l.source_id)))]
  const others = otherIds.length
    ? (((await supabase.from('issues').select(ISSUE_COLUMNS).in('id', otherIds)).data ?? []) as unknown as Issue[])
    : []
  return {
    issue,
    parent: (parent.data as unknown as Issue | null) ?? null,
    children: (children.data ?? []) as unknown as Issue[],
    // A linked issue you can't see (another private project) isn't listed.
    links: linkRows.flatMap((link) => {
      const other = others.find((o) => o.id === (link.source_id === issue.id ? link.target_id : link.source_id))
      return other ? [{ link, other }] : []
    }),
    attachments: (attachments.data ?? []) as Attachment[],
    webLinks: (webLinks.data ?? []) as WebLink[],
    devLinks: (devLinks.data ?? []) as DevLink[],
    docs: (docs.data ?? []) as Doc[],
    comments: (comments.data ?? []) as Comment[],
    reactions: (reactions.data ?? []) as CommentReaction[],
    events: (events.data ?? []) as IssueEvent[],
    watchers: ((watchers.data ?? []) as { profile_id: string }[]).map((w) => w.profile_id),
  }
}

/** The height of the phone dialog's pinned activity tabs. */
const SHEET_BAR = 48

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Typography variant="caption" component="div" sx={{ color: 'text.secondary', fontWeight: 600, mb: 0.5 }}>
        {label}
      </Typography>
      {children}
    </Box>
  )
}

/**
 * onClose: shown over a page (the dialog or the side panel) rather than as one.
 * Either way its bar stays put and what is under it scrolls.
 * panel: in the side panel.
 * viewMode / onViewMode: how issues open on a wide screen, chosen from here.
 */
export default function IssueView({ issueKey, onClose, panel = false, viewMode, onViewMode }: {
  issueKey: string
  onClose?: () => void
  panel?: boolean
  viewMode?: IssueViewMode
  onViewMode?: (mode: IssueViewMode) => Promise<string | null>
}) {
  const me = useMe()
  const navigate = useNavigate()
  const ws = useWorkspace()
  const { profiles, issueTypes, projectById, typeById, statusesOf, profileById, roleOf } = ws
  const [data, setData] = useState<Loaded | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'comments' | 'history'>('comments')
  const [editingTitle, setEditingTitle] = useState(false)
  const [title, setTitle] = useState('')
  // Where the title's editor starts: what the click selected.
  const titleCaret = useRef<[number, number] | null>(null)
  const [editingDescription, setEditingDescription] = useState(false)
  const [fullDescription, setFullDescription] = useState(false)
  const [description, setDescription] = useState('')
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [moving, setMoving] = useState(false)
  const [flagging, setFlagging] = useState(false)
  const unplanning = useUnplanning()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [typeAnchor, setTypeAnchor] = useState<HTMLElement | null>(null)
  const [parentAnchor, setParentAnchor] = useState<HTMLElement | null>(null)
  // On a phone the dialog is already full screen (IssueDialog's breakpoint):
  // no "open as a page" nor a choice of how issues open. Two columns (the
  // issue, its fields beside it) from a desktop's width, in the dialog and the
  // side panel alike; narrower (a tablet, a phone) one column in reading order.
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('md'))
  const narrow = !useMediaQuery(theme.breakpoints.up('lg'))
  // Narrow and filling the height (a phone's dialog, the side panel): a bar
  // the issue scrolls under, and the activity a sheet pinned to the foot.
  const pinned = narrow && !!onClose && (phone || panel)
  const [sheet, setSheet] = useState(false)
  const [viewAnchor, setViewAnchor] = useState<HTMLElement | null>(null)

  const reload = useCallback(async () => {
    setData(await loadIssue(issueKey))
  }, [issueKey])

  // Empty sections stay folded into the quick-add buttons until one is asked for.
  const [revealed, setRevealed] = useState<QuickAdd[]>([])
  // The todos load themselves; null until they have. So do the test cases.
  const [todoCount, setTodoCount] = useState<number | null>(null)
  const [testCount, setTestCount] = useState<number | null>(null)
  const { openCreate } = useLayout()

  useEffect(() => {
    setData(undefined)
    setRevealed([])
    setTodoCount(null)
    setTestCount(null)
    reload()
  }, [reload])

  const closing = useClosing(() => data?.children ?? [], reload)
  const issue = data?.issue
  // Having looked at an issue is what reading its notifications means.
  const { markIssueRead } = useNotifications()
  useEffect(() => {
    if (issue?.id) markIssueRead(issue.id)
  }, [issue?.id, markIssueRead])
  // An unsaved description is kept in this browser until it is saved or
  // cancelled; editing again picks it up.
  const descriptionDraftKey = issue ? draftKey(me.id, 'issue-description', issue.id) : null
  const [draft, setDraft] = useState<string | null>(null)
  const leftDescription = useRef(false)
  useEffect(() => {
    if (!descriptionDraftKey) return
    const kept = readDraft(descriptionDraftKey)
    // Saved since (here or elsewhere) to the same text: nothing is unsaved.
    if (kept !== null && kept === issue?.description) clearDraft(descriptionDraftKey)
    else setDraft(kept)
    // Read once per issue; the draft then follows the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [descriptionDraftKey])

  const project = projectById(issue?.project_id)
  const meta = useProjectMeta(issue?.project_id)
  const role = roleOf(issue?.project_id)
  const editable = can.editIssues(role)
  const people = useMemo(() => (project && meta ? assignable(project, profiles, meta.members) : []), [project, meta, profiles])
  // Who @ can reach: whoever can see the project.
  const mentionables = useMemo<Profile[]>(
    () => (project && meta ? profiles.filter((p) => p.active && roleIn(project, p, meta.members) !== null) : []),
    [project, meta, profiles],
  )

  if (data === undefined) return <Loading minHeight={320} />
  if (!data || !issue || !project) {
    return (
      <Box sx={{ p: 4 }}>
        <Alert severity="warning" action={onClose && <Button onClick={onClose}>Close</Button>}>
          {issueKey} doesn't exist, or you don't have access to its project.
        </Alert>
      </Box>
    )
  }

  const type = typeById(issue.type_id)
  const level = type?.level ?? 'standard'
  const testsOn = featureOn(project, 'tests')
  const development = featureOn(project, 'development') && <Development key={issue.id} issue={issue} links={data.devLinks} />

  // A section with something in it shows; an empty one only once asked for
  // from the quick-add buttons (and only to whoever can add to it).
  const has: Record<QuickAdd, boolean> = {
    children: data.children.length > 0,
    links: data.links.length > 0,
    attach: data.attachments.length > 0,
    web: data.webLinks.length > 0,
    docs: data.docs.length > 0,
    tests: !!testCount,
    todos: !!todoCount,
  }
  const show = (k: QuickAdd) => has[k] || revealed.includes(k)
  const reveal = (k: QuickAdd) => () => setRevealed((r) => (r.includes(k) ? r : [...r, k]))
  const attachInputId = `attach-${issue.id}`
  const epicLevel = level === 'epic'
  const quickAdds = ([
    editable && level !== 'subtask' && {
      key: 'children', label: epicLevel ? 'Add issue' : 'Add sub-task', icon: <AccountTreeOutlinedIcon />,
      // An epic's issue is a whole issue: the create dialog, under this epic.
      onClick: epicLevel
        ? () => openCreate({ projectId: issue.project_id, parent: issue, onCreated: (i) => setData((d) => d && { ...d, children: [...d.children, i] }) })
        : reveal('children'),
    },
    editable && { key: 'links', label: 'Link issue', icon: <AddLinkIcon />, onClick: reveal('links') },
    testsOn && can.editTests(role) && testCount === 0 && { key: 'tests', label: 'Add test cases', icon: <FactCheckOutlinedIcon />, onClick: reveal('tests') },
    editable && { key: 'attach', label: 'Attach', icon: <AttachFileIcon />, htmlFor: attachInputId },
    editable && { key: 'web', label: 'Add link', icon: <LanguageIcon />, onClick: reveal('web') },
    can.addDocs(role) && { key: 'docs', label: 'Add doc', icon: <DescriptionOutlinedIcon />, onClick: reveal('docs') },
    todoCount === 0 && { key: 'todos', label: 'Add todo', icon: <CheckCircleOutlinedIcon />, onClick: reveal('todos') },
  ] as (QuickButton | false)[]).filter((q): q is QuickButton => !!q && !show(q.key))
  const statuses = statusesOf(issue.project_id)
  const fields = meta ? fieldsFor(meta.fields, issue.type_id) : []
  const watching = data.watchers.includes(me.id)
  const parentLevel = parentLevelFor(level)
  const parentWord = level === 'subtask' ? 'parent' : 'epic'
  // A type can change only within its level (issues_guard keeps the hierarchy).
  const sameLevelTypes = issueTypes.filter((t) => t.level === level && (!t.archived || t.id === issue.type_id))

  // Saves a change: whether it was saved; why not, in the view's alert.
  async function save(patch: IssueWrite) {
    setError(null)
    const failed = await write(patch)
    if (failed) setError(failed)
    return !failed
  }

  // Saves a change: why it wasn't saved, or null.
  async function write(patch: IssueWrite) {
    if (!issue) return "That change wasn't saved."
    const { data: row, error: e } = await supabase.from('issues').update(patch).eq('id', issue.id).select(ISSUE_DETAIL_COLUMNS).single()
    if (e || !row) return errorMessage(e, "That change wasn't saved.")
    setData((d) => (d ? { ...d, issue: row as unknown as IssueDetail } : d))
    emitIssueChange(issue.id)
    // Its sub-tasks went with it, and may have lost their status.
    if ('place' in patch) {
      await reload()
      return null
    }
    // The history and watchers come from triggers; so does a flag's comment.
    const flag = 'flag_reason' in patch
    const [events, watchers, comments] = await Promise.all([
      supabase.from('issue_events').select('*').eq('issue_id', issue.id).order('created_at'),
      supabase.from('issue_watchers').select('profile_id').eq('issue_id', issue.id),
      flag ? supabase.from('comments').select('*').eq('issue_id', issue.id).order('created_at') : Promise.resolve({ data: null }),
    ])
    setData((d) => d && {
      ...d,
      events: (events.data ?? d.events) as IssueEvent[],
      watchers: ((watchers.data ?? []) as { profile_id: string }[]).map((w) => w.profile_id),
      comments: (comments.data ?? d.comments) as Comment[],
    })
    return null
  }

  // Closing it first clears what's in the way.
  const changeStatus = (id: string) => closing.ask([issue], id, () => save({ status_id: id }))

  // The epic (or a sub-task's parent) is changed from the breadcrumb.
  async function changeParent(p: Issue | null) {
    if (level === 'subtask' && !p) return
    if (p?.id === issue!.parent_id) return setParentAnchor(null)
    if (await save({ parent_id: p?.id ?? null })) {
      setData((d) => d && { ...d, parent: p })
      setParentAnchor(null)
    }
  }

  async function saveTitle() {
    const t = title.trim()
    if (!t || t === issue!.title) return setEditingTitle(false)
    if (await save({ title: t })) setEditingTitle(false)
  }

  async function saveDescription() {
    if (await save({ description: isBlankHtml(description) ? '' : sanitizeHtml(description) })) {
      dropDraft()
      setEditingDescription(false)
    }
  }

  function editDescription(html: string) {
    setDescription(html)
    const unsaved = html === issue!.description || (isBlankHtml(html) && isBlankHtml(issue!.description)) ? null : html
    writeDraft(descriptionDraftKey!, unsaved)
    setDraft(unsaved)
  }

  function dropDraft() {
    clearDraft(descriptionDraftKey!)
    setDraft(null)
  }

  function cancelDescription() {
    dropDraft()
    setEditingDescription(false)
  }

  async function toggleWatch() {
    const { error: e } = watching
      ? await supabase.from('issue_watchers').delete().eq('issue_id', issue!.id).eq('profile_id', me.id)
      : await supabase.from('issue_watchers').insert({ issue_id: issue!.id, profile_id: me.id })
    if (e) return setError(errorMessage(e))
    setData((d) => d && { ...d, watchers: watching ? d.watchers.filter((w) => w !== me.id) : [...d.watchers, me.id] })
  }

  async function remove() {
    setBusy(true)
    const { error: e } = await supabase.from('issues').delete().eq('id', issue!.id)
    setBusy(false)
    if (e) return setError(errorMessage(e))
    // Its rows went with it; the stored files may now go too.
    const stored = (data?.attachments ?? []).flatMap((a) => (a.storage_path ? [a.storage_path] : []))
    if (stored.length) void supabase.storage.from('attachments').remove(stored)
    setDeleting(false)
    emitIssueChange(issue!.id)
    if (onClose) onClose()
    else navigate(`/projects/${project!.key}`)
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}#${issuePath(issue!.key)}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard can be refused; the key is on screen anyway.
    }
  }

  const setCustom = (fieldId: string, v: CustomValues[string] | undefined) => {
    const next = { ...issue.custom }
    if (v === undefined) delete next[fieldId]
    else next[fieldId] = v
    return save({ custom: next })
  }

  const projectLink = (
    <MuiLink component={Link} to={`/projects/${project.key}`} underline="hover" color="text.secondary"
      sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
      <ProjectAvatar project={project} size={20} />
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.name}</Box>
    </MuiLink>
  )

  // The epic (or parent), changed from here.
  const parentCrumb =
    data.parent ? (
      <Stack key="parent" direction="row" sx={{ alignItems: 'center', '&:hover .change-parent, & .change-parent:focus-visible': { opacity: 1 } }}>
        <MuiLink component={Link} to={{ search: `?issue=${data.parent.key}` }} underline="hover" color="text.secondary"
          sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <TypeIcon type={typeById(data.parent.type_id)} size={16} />
          {data.parent.key}
        </MuiLink>
        {editable && parentLevel && (
          <Tooltip title={`Change ${parentWord}`}>
            <IconButton size="small" className="change-parent" aria-label={`Change ${parentWord}`}
              onClick={(e) => setParentAnchor(e.currentTarget)}
              sx={{ ml: 0.25, p: 0.25, opacity: { xs: 1, md: 0 }, transition: 'opacity 120ms' }}>
              <EditOutlinedIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}
      </Stack>
    ) : (
      editable && parentLevel === 'epic' && (
        <Button key="parent" size="small" color="inherit" startIcon={<TypeIcon type={issueTypes.find((t) => t.level === 'epic')} size={16} tooltip={false} />}
          onClick={(e) => setParentAnchor(e.currentTarget)} sx={{ color: 'text.secondary', minWidth: 0, py: 0, whiteSpace: 'nowrap' }}>
          Add epic
        </Button>
      )
    )

  // The issue's type (changed from its icon), key and link.
  const keyCrumb = (
    <Stack key="issue" direction="row" spacing={0.5} sx={{ alignItems: 'center', minWidth: 0 }}>
      {editable && sameLevelTypes.length > 1 ? (
        <Tooltip title={`${type?.name ?? 'Issue'}: change type`}>
          <IconButton size="small" aria-label="Change type" aria-haspopup="menu" onClick={(e) => setTypeAnchor(e.currentTarget)}
            sx={{ p: 0.25, borderRadius: 1 }}>
            <TypeIcon type={type} size={16} tooltip={false} />
          </IconButton>
        </Tooltip>
      ) : (
        <TypeIcon type={type} size={16} />
      )}
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{issue.key}</Typography>
      <Tooltip title={copied ? 'Link copied' : 'Copy link'}>
        <IconButton size="small" aria-label="Copy link" onClick={copyLink} sx={{ p: 0.25 }}>
          {copied ? <CheckIcon color="success" sx={{ fontSize: 16 }} /> : <LinkIcon sx={{ fontSize: 16 }} />}
        </IconButton>
      </Tooltip>
    </Stack>
  )

  // Admins and managers move it; a sub-task sits with its parent.
  const targets = meta && can.planIssues(role) ? placeTargets(project, meta.cycles, level) : []

  const actions = (
    <>
      <Tooltip title={watching ? 'Stop watching' : 'Watch: hear about every change'}>
        <Button size="small" color="inherit" startIcon={watching ? <VisibilityIcon /> : <VisibilityOutlinedIcon />} onClick={toggleWatch}
          aria-pressed={watching} aria-label={watching ? 'Stop watching' : 'Watch'}>
          {data.watchers.length}
        </Button>
      </Tooltip>
      {onClose && !phone && (
        <Tooltip title="Open as a page">
          <IconButton aria-label="Open as a page" component={Link} to={issuePath(issue.key)}><OpenInFullIcon fontSize="small" /></IconButton>
        </Tooltip>
      )}
      {onViewMode && !phone && (
        <>
          <Tooltip title="How issues open">
            <IconButton aria-label="How issues open" aria-haspopup="menu" onClick={(e) => setViewAnchor(e.currentTarget)}>
              {viewMode === 'drawer' ? <ViewSidebarOutlinedIcon fontSize="small" /> : <WebAssetOutlinedIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          <Menu anchorEl={viewAnchor} open={!!viewAnchor} onClose={() => setViewAnchor(null)}>
            <Typography variant="caption" component="div" sx={{ px: 2, py: 0.5, color: 'text.secondary', fontWeight: 600 }}>
              Open issues as
            </Typography>
            {([['modal', 'Dialog', <WebAssetOutlinedIcon key="i" fontSize="small" />],
              ['drawer', 'Side panel', <ViewSidebarOutlinedIcon key="i" fontSize="small" />]] as const).map(([mode, label, icon]) => (
              <MenuItem key={mode} selected={viewMode === mode}
                onClick={async () => {
                  setViewAnchor(null)
                  if (mode === viewMode) return
                  const failed = await onViewMode(mode)
                  if (failed) setError(failed)
                }}>
                <ListItemIcon>{icon}</ListItemIcon>
                {label}
                {viewMode === mode && <CheckIcon fontSize="small" sx={{ ml: 'auto', pl: 2, color: 'primary.main' }} />}
              </MenuItem>
            ))}
          </Menu>
        </>
      )}
      {can.deleteIssues(role) && (
        <>
          <IconButton aria-label="More actions" onClick={(e) => setMenu(e.currentTarget)}><MoreHorizIcon /></IconButton>
          <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
            {targets.length > 0 && (
              <MenuItem onClick={() => { setMenu(null); setMoving(true) }}>
                <ListItemIcon><DriveFileMoveOutlinedIcon fontSize="small" /></ListItemIcon>
                Move…
              </MenuItem>
            )}
            <MenuItem onClick={() => { setMenu(null); setDeleting(true) }} sx={{ color: 'error.main' }}>
              <ListItemIcon><DeleteOutlineIcon fontSize="small" color="error" /></ListItemIcon>
              Delete issue
            </MenuItem>
          </Menu>
        </>
      )}
      {onClose && <IconButton aria-label="Close" onClick={onClose}><CloseIcon /></IconButton>}
      <Menu anchorEl={typeAnchor} open={!!typeAnchor} onClose={() => setTypeAnchor(null)}>
        <Typography variant="caption" component="div" sx={{ px: 2, py: 0.5, color: 'text.secondary', fontWeight: 600 }}>
          Change type
        </Typography>
        {sameLevelTypes.map((t) => (
          <MenuItem key={t.id} selected={t.id === issue.type_id} disabled={t.archived && t.id !== issue.type_id}
            onClick={() => {
              setTypeAnchor(null)
              if (t.id !== issue.type_id) save({ type_id: t.id })
            }}>
            <ListItemIcon><TypeIcon type={t} tooltip={false} /></ListItemIcon>
            {t.name}
          </MenuItem>
        ))}
      </Menu>
      <Popover open={!!parentAnchor} anchorEl={parentAnchor} onClose={() => setParentAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
        <Box sx={{ p: 2, width: 360, maxWidth: 'calc(100vw - 32px)' }}>
          {parentLevel && (
            <IssuePicker label={level === 'subtask' ? 'Parent' : 'Epic'} value={data.parent} projectId={issue.project_id} autoFocus
              typeIds={issueTypes.filter((t) => t.level === parentLevel).map((t) => t.id)} exclude={[issue.id]}
              onChange={(p) => changeParent(p)} />
          )}
          {level === 'standard' && data.parent && (
            <Button size="small" color="inherit" sx={{ mt: 1 }} onClick={() => changeParent(null)}>Remove epic</Button>
          )}
        </Box>
      </Popover>
    </>
  )

  // Narrow: the key and the actions on top (on a phone or in the side panel, a
  // bar the issue scrolls under), the project and the epic beneath. Wide: one
  // row, the project leading the breadcrumb.
  const phoneBar = (
    <Stack direction="row" spacing={0.5} data-issue-bar
      sx={{ alignItems: 'center', minHeight: 48, flex: 'none',
        ...(pinned && { px: 2, pt: 0.5, borderBottom: 1, borderColor: 'divider' }) }}>
      <Box sx={{ flexGrow: 1, minWidth: 0, display: 'flex' }}>{keyCrumb}</Box>
      {actions}
    </Stack>
  )
  const phoneTrail = (
    <Breadcrumbs sx={{ mt: 1, minWidth: 0, typography: 'body2', '& ol': { flexWrap: 'nowrap' }, '& li': { minWidth: 0 } }}>
      {projectLink}
      {parentCrumb}
    </Breadcrumbs>
  )
  const header = (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minHeight: 40 }}>
      <Breadcrumbs sx={{ flexGrow: 1, minWidth: 0, '& ol': { flexWrap: 'nowrap' } }}>
        {projectLink}
        {parentCrumb}
        {keyCrumb}
      </Breadcrumbs>
      {actions}
    </Stack>
  )

  // Edited where it stands: the text keeps its box (hidden, it still sizes it
  // as you type, line by line) and the editor lies exactly over it, so nothing
  // moves. One line is as tall as the flag button beside it.
  const titleSx = { typography: 'h5', px: 1, py: 0.5, borderRadius: 1, overflowWrap: 'anywhere' } as const
  const titleText = (
    <Box sx={{ position: 'relative', ml: -1 }}>
      <Typography
        variant="h5"
        component="h1"
        onClick={(e) => {
          if (!editable) return
          // The click put the caret in the text (or a drag selected some): the editor takes it over.
          const at = window.getSelection()
          titleCaret.current = at?.anchorNode && at.focusNode && e.currentTarget.contains(at.anchorNode) && e.currentTarget.contains(at.focusNode)
            ? [Math.min(at.anchorOffset, at.focusOffset), Math.max(at.anchorOffset, at.focusOffset)]
            : [issue.title.length, issue.title.length]
          setTitle(issue.title)
          setEditingTitle(true)
        }}
        sx={{ ...titleSx, cursor: editable ? 'text' : 'default', '&:hover': editable ? { bgcolor: 'action.hover' } : undefined,
          ...(editingTitle && { visibility: 'hidden', whiteSpace: 'pre-wrap' }) }}
      >
        {/* Emptied, it is still a line tall. */}
        {editingTitle ? `${title}\u200b` : issue.title}
      </Typography>
      {editingTitle && (
        <Box
          component="textarea"
          autoFocus
          rows={1}
          aria-label="Summary"
          maxLength={255}
          value={title}
          onFocus={(e: FocusEvent<HTMLTextAreaElement>) => {
            if (titleCaret.current) e.currentTarget.setSelectionRange(...titleCaret.current)
            titleCaret.current = null
          }}
          // One line of text, however it wraps.
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setTitle(e.target.value.replace(/\s*\n\s*/g, ' '))}
          onBlur={saveTitle}
          onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              saveTitle()
            }
            escapeTo(() => setEditingTitle(false))(e)
          }}
          sx={{ ...titleSx, position: 'absolute', inset: 0, width: '100%', height: '100%', m: 0, border: 0, resize: 'none', overflow: 'hidden',
            display: 'block', color: 'inherit', bgcolor: 'transparent', whiteSpace: 'pre-wrap', outline: 2, outlineColor: 'primary.main', outlineOffset: -1 }}
        />
      )}
    </Box>
  )

  // The title, and at its far right the issue's flag: lit when flagged.
  const titleBlock = (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>{titleText}</Box>
      <FlagButton issue={issue} editable={editable} onFlag={() => setFlagging(true)} onRemove={() => save({ flag_reason: null })} />
    </Stack>
  )

  const leaveDescription = () => {
    leftDescription.current = true
    setEditingDescription(false)
  }
  const descriptionBlock = (
    <Section title="Description"
      action={draft !== null && editable && (
        <Typography variant="caption" data-draft sx={{ color: 'warning.main', fontWeight: 600 }}>
          {editingDescription ? 'Unsaved changes' : `Unsaved draft: ${phone ? 'tap' : 'click'} to continue`}
        </Typography>
      )}>
      {editingDescription ? (
        // Esc leaves the editor, keeping what's typed as the draft; the next closes the issue.
        <Box onKeyDown={escapeTo(leaveDescription)}>
          <RichTextEditor label="Description" hideLabel value={description} onChange={editDescription} mentionables={mentionables} autoFocus
            minHeight={160} onSubmit={saveDescription} onEscape={leaveDescription} />
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <Button variant="contained" size="small" onClick={saveDescription}>Save</Button>
            <Button size="small" onClick={cancelDescription}>Cancel</Button>
          </Stack>
        </Box>
      ) : (
        <Box
          // Left with Esc: the focus stays here, so the next Esc reaches the dialog.
          ref={(el: HTMLElement | null) => {
            if (!el || !leftDescription.current) return
            leftDescription.current = false
            el.focus({ preventScroll: true })
          }}
          tabIndex={-1}
          onClick={() => {
            if (!editable) return
            setDescription(draft ?? issue.description)
            setEditingDescription(true)
          }}
          sx={{ cursor: editable ? 'text' : 'default', borderRadius: 1, p: 1, mx: -1, outline: 'none', '&:hover': editable ? { bgcolor: 'action.hover' } : undefined }}
        >
          {isBlankHtml(issue.description) ? (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>{editable ? 'Add a description…' : 'No description.'}</Typography>
          ) : (
            <LongText html={issue.description} what="description" limit={392} full={fullDescription} onFull={setFullDescription} />
          )}
        </Box>
      )}
    </Section>
  )

  const statusField = waitsIn(issue.place) ? (
    <WaitingStatus issue={issue} level={level} statuses={statuses} plans={can.planIssues(role)} childIssues={data.children}
      plannable={featureOn(project, 'board') || featureOn(project, 'cycles')} onChange={changeStatus} />
  ) : (
    // Only the moves the workflow allows from where it is.
    <StatusSelect value={issue.status_id} statuses={allowedStatuses(project, meta?.transitions ?? [], statuses, issue.status_id)}
      disabled={!editable} onChange={changeStatus} />
  )

  const statusBlock = (
    <Box>
      {statusField}
      <IssueAges issue={issue} />
    </Box>
  )

  // With Releases off for the project the field is hidden; its value stays.
  const releasesOn = featureOn(project, 'releases')

  // Every other field. One column beside the issue; in one column, two per
  // row from tablet width (a wide field keeps its row), one on a phone.
  const single = narrow ? { xs: 12, sm: 6 } : 12
  const fieldsGrid = (
    <Grid container columnSpacing={2} rowSpacing={narrow ? 2 : 3}>
      <Grid size={single}>
        {/* On the Board or in a cycle it changes hands, but is never without one. */}
        <PersonPicker label="Owner" value={issue.assignee_id} options={people} disabled={!editable} noneLabel="No owner"
          allowNone={waitsIn(issue.place) || !issue.assignee_id}
          onChange={(id) => save({ assignee_id: id })} />
      </Grid>
      <Grid size={single}>
        {/* The owner isn't one of them: made the owner, an assignee leaves the list (issues_guard). */}
        <PeoplePicker label="Assignees" value={issue.coassignee_ids} options={people.filter((p) => p.id !== issue.assignee_id)} disabled={!editable}
          onChange={(ids) => save({ coassignee_ids: ids })} />
      </Grid>
      <Grid size={single}>
        <PrioritySelect value={issue.priority} disabled={!editable} onChange={(p) => save({ priority: p })} />
      </Grid>
      <Grid size={12}>
        {editable ? (
          <LabelsInput projectId={issue.project_id} value={issue.labels} onChange={(labels) => save({ labels })} />
        ) : (
          <Detail label="Labels"><Typography variant="body2">{issue.labels.join(', ') || 'None'}</Typography></Detail>
        )}
      </Grid>
      <Grid size={single}>
        <TextField key={`sp-${issue.story_points}`} label="Effort" type="number" defaultValue={issue.story_points ?? ''} disabled={!editable}
          fullWidth slotProps={{ htmlInput: { min: 0, step: 0.5, inputMode: 'decimal' } }}
          onBlur={(e) => {
            const v = e.target.value === '' ? null : Number(e.target.value)
            if (v !== issue.story_points) save({ story_points: v })
          }} />
      </Grid>
      {meta && releasesOn && (
        <Grid size={12}>
          <ReleaseField value={issue.release_id} releases={meta.releases} disabled={!editable} onChange={(id) => save({ release_id: id })} />
        </Grid>
      )}
      <Grid size={6}>
        <TextField label="Start date" type="date" value={issue.start_date ?? ''} disabled={!editable} fullWidth
          slotProps={{ inputLabel: { shrink: true } }} onChange={(e) => save({ start_date: e.target.value || null })} />
      </Grid>
      <Grid size={6}>
        <TextField label="Due date" type="date" value={issue.due_date ?? ''} disabled={!editable} fullWidth
          slotProps={{ inputLabel: { shrink: true } }} onChange={(e) => save({ due_date: e.target.value || null })} />
      </Grid>
      {fields.map((f) => (
        <Grid key={f.id} size={f.kind === 'text' ? 12 : single}>
          {editable ? (
            <CustomFieldInput key={JSON.stringify(issue.custom[f.id] ?? null)} field={f} value={issue.custom[f.id]}
              people={profiles.filter((p) => p.active)} onLeave onChange={(v) => setCustom(f.id, v)} />
          ) : (
            <Detail label={f.name}>
              <CustomFieldValue field={f} value={issue.custom[f.id]} person={profileById(issue.custom[f.id] as string)} />
            </Detail>
          )}
        </Grid>
      ))}
      {/* Last, after the project's own fields. */}
      <Grid size={single}>
        <PersonPicker label="Reporter" value={issue.reporter_id} options={profiles.filter((p) => p.active)} disabled={!editable}
          allowNone={false} onChange={(id) => id && save({ reporter_id: id })} />
      </Grid>
    </Grid>
  )

  const stamps = (
    <Stack direction={narrow ? 'row' : 'column'} sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 0.5 }}>
      <Typography variant="caption" sx={{ color: 'text.secondary' }} title={formatDayTime(issue.created_at)}>
        Created {timeAgo(issue.created_at)}
      </Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary' }} title={formatDayTime(issue.updated_at)}>
        Updated {timeAgo(issue.updated_at)}
      </Typography>
      {issue.resolved_at && (
        <Typography variant="caption" sx={{ color: 'text.secondary' }} title={formatDayTime(issue.resolved_at)}>
          Resolved {timeAgo(issue.resolved_at)}
        </Typography>
      )}
    </Stack>
  )

  const quickAddBar = quickAdds.length > 0 && (
    <Stack direction="row" role="toolbar" aria-label="Add to this issue" sx={{ flexWrap: 'wrap', gap: 1, mt: 1.5 }}>
      {quickAdds.map((q) => (
        <Button key={q.key} size="small" color="inherit" startIcon={q.icon} onClick={q.onClick}
          {...(q.htmlFor ? { component: 'label', htmlFor: q.htmlFor } : {})}
          sx={{ bgcolor: 'action.hover', color: 'text.secondary', borderRadius: 1.5, px: 1.25, fontWeight: 500, whiteSpace: 'nowrap',
            '&:hover': { bgcolor: 'action.selected', color: 'text.primary' } }}>
          {q.label}
        </Button>
      ))}
    </Stack>
  )

  // What's attached to the issue: each shows once it has something (or is asked for).
  const sections = (
    <>
      {show('children') && (
        <Children parent={issue} issues={data.children} role={role} startAdding={revealed.includes('children')}
          onChange={(children) => setData((d) => d && { ...d, children })} />
      )}
      {show('links') && (
        <Links issue={issue} links={data.links} role={role} startAdding={revealed.includes('links')}
          onChange={(links) => setData((d) => d && { ...d, links })} />
      )}
      {/* Mounted while folded away, to know whether there are any; not at all with Tests off. */}
      {testsOn && (
        <IssueTestCases key={issue.id} issue={issue} project={project} role={role} shown={show('tests')}
          autoStart={revealed.includes('tests')} onCount={setTestCount} />
      )}
      <Attachments issueId={issue.id} attachments={data.attachments} role={role} inputId={attachInputId} collapsed={!show('attach')}
        onChange={(attachments) => setData((d) => d && { ...d, attachments })} />
      {show('web') && (
        <WebLinks issueId={issue.id} links={data.webLinks} role={role} startAdding={revealed.includes('web')}
          onChange={(update) => setData((d) => d && { ...d, webLinks: update(d.webLinks) })} />
      )}
      {show('docs') && (
        <Section title="Docs">
          <DocsList projectId={issue.project_id} issueId={issue.id} docs={data.docs} role={role} dense
            onChange={(docs) => setData((d) => d && { ...d, docs })} />
        </Section>
      )}
      {/* Yours and your shared lists': todos are not the issue's, so
          anyone who can see the issue may keep them here. Mounted while
          folded away, to know whether there are any. */}
      <Box hidden={!show('todos')}>
        <Section title="Todos">
          <TodoList issue={{ id: issue.id, key: issue.key }} onCount={setTodoCount} autoFocus={revealed.includes('todos')} />
        </Section>
      </Box>
    </>
  )

  const commentsLabel = `Comments${data.comments.length ? ` (${data.comments.length})` : ''}`
  const activityContent = tab === 'comments' ? (
    <Comments issueId={issue.id} comments={data.comments} attachments={data.attachments} role={role} mentionables={mentionables}
      reactions={data.reactions}
      onChange={(update) => setData((d) => d && { ...d, comments: update(d.comments) })}
      onReactionsChange={(update) => setData((d) => d && { ...d, reactions: update(d.reactions) })}
      onAttachmentsChange={(update) => setData((d) => d && { ...d, attachments: update(d.attachments) })} />
  ) : (
    <History events={releasesOn ? data.events : data.events.filter((e) => e.field !== 'release')} />
  )

  const activity = (
    <Box>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant={narrow ? 'fullWidth' : 'standard'}
        sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="comments" label={commentsLabel} />
        <Tab value="history" label="History" />
      </Tabs>
      {activityContent}
    </Box>
  )

  // In the phone dialog and the narrow side panel, comments and history are tabs pinned to the foot: a
  // tab slides them up over the issue, under its bar; the same tab, the
  // floating button or Esc folds them away.
  const openTab = (v: typeof tab) => () => {
    if (sheet && tab === v) return setSheet(false)
    setTab(v)
    setSheet(true)
  }
  const safeBottom = 'env(safe-area-inset-bottom, 0px)'
  const activitySheet = (
    <Box data-activity={sheet ? 'open' : 'closed'}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && sheet && !e.defaultPrevented) {
          e.stopPropagation()
          setSheet(false)
        }
      }}
      sx={{ position: 'absolute', inset: 0, zIndex: 2, display: 'flex', flexDirection: 'column', bgcolor: 'background.paper',
        borderTop: 1, borderColor: 'divider', boxShadow: sheet ? 8 : 'none',
        transform: sheet ? 'none' : `translateY(calc(100% - ${SHEET_BAR}px - ${safeBottom}))`,
        transition: theme.transitions.create(['transform', 'box-shadow'], { duration: theme.transitions.duration.shorter }) }}>
      <Stack direction="row" sx={{ alignItems: 'center', flex: 'none', pb: sheet ? 0 : safeBottom }}>
        <Tabs value={tab} variant="fullWidth" aria-label="Activity"
          sx={{ flexGrow: 1, minHeight: SHEET_BAR,
            '& .MuiTabs-indicator': { opacity: sheet ? 1 : 0 },
            ...(!sheet && { '& .MuiTab-root.Mui-selected': { color: 'text.secondary' } }) }}>
          <Tab value="comments" label={commentsLabel} onClick={openTab('comments')} sx={{ minHeight: SHEET_BAR }} />
          <Tab value="history" label="History" onClick={openTab('history')} sx={{ minHeight: SHEET_BAR }} />
        </Tabs>
      </Stack>
      <Box data-activity-body inert={!sheet} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, pt: 2, pb: `calc(72px + ${safeBottom})` }}>
        {activityContent}
      </Box>
      {sheet && (
        <Fab size="small" color="default" aria-label="Hide activity" onClick={() => setSheet(false)}
          sx={{ position: 'absolute', right: 16, bottom: `calc(16px + ${safeBottom})` }}>
          <ExpandMoreIcon />
        </Fab>
      )}
    </Box>
  )

  const phoneBody = (
    // Narrow, the issue reads top to bottom: what it is, what state it's in,
    // what it says, what's on it, its fields, then the conversation.
    <Stack spacing={2.5} sx={{ mt: 3 }}>
      <Box>
        {titleBlock}
        {quickAddBar}
      </Box>
      {statusBlock}
      {descriptionBlock}
      {sections}
      <Section title="Details">
        {fieldsGrid}
        {development && <Box sx={{ mt: 2 }}>{development}</Box>}
        <Box sx={{ mt: 2 }}>{stamps}</Box>
      </Section>
      {!pinned && activity}
    </Stack>
  )

  const errorAlert = error && <Alert severity="error" onClose={() => setError(null)} sx={{ mt: 1 }}>{error}</Alert>
  const flagDialog = <FlagDialog issue={flagging ? issue : null} onSubmit={(reason) => write({ flag_reason: reason })} onClose={() => setFlagging(false)} />
  // Started work going back to where nothing has a status is asked about on top of it.
  const moveDialog = moving && meta && (
    <MoveDialog issueKey={issue.key} targets={targets} here={placeKey(issue)} hereName={placeName(issue, meta.cycles)}
      needsOwner={(to) => needsOwner(issue, placePatch(to))} people={people}
      onMove={(to, owner) => new Promise((resolve) => {
        const asked = unplanning.ask([issue], to.place, async () => {
          const failed = await write({ ...placePatch(to), ...(owner && { assignee_id: owner }) })
          if (!failed) setMoving(false)
          resolve(failed)
        })
        // Being asked: the dialog waits on the answer, not on a save.
        if (asked) resolve(null)
      })}
      onClose={() => setMoving(false)} />
  )
  const confirmDelete = (
    <ConfirmDialog open={deleting} title={`Delete ${issue.key}?`} destructive confirmLabel="Delete" busy={busy}
      message={
        <>
          It and its comments, history{level === 'standard' ? ' and sub-tasks' : ''} are deleted for good.
          {level === 'epic' && ' Its issues stay, without an epic.'} So are its files.
        </>
      }
      onConfirm={remove} onClose={() => setDeleting(false)} />
  )

  const dialogs = (
    <>
      {confirmDelete}
      {flagDialog}
      {moveDialog}
      {unplanning.dialog}
      {closing.dialog}
    </>
  )

  // The phone dialog and the narrow side panel fill their height: the bar, the issue
  // scrolling beneath it, the activity tabs at the foot.
  if (pinned) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        {phoneBar}
        {errorAlert && <Box sx={{ px: 2, flex: 'none' }}>{errorAlert}</Box>}
        <Box sx={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <Box inert={sheet} sx={{ height: '100%', overflowY: 'auto', px: 2, pt: 1.5, pb: `calc(${SHEET_BAR + 24}px + ${safeBottom})` }}>
            {phoneTrail}
            {phoneBody}
          </Box>
          {activitySheet}
        </Box>
        {dialogs}
      </Box>
    )
  }

  // As a page on a tablet or a phone the window scrolls, the bar stopping
  // below the app's header.
  if (narrow && !onClose) {
    return (
      <>
        <Box sx={{ position: 'sticky', top: { xs: 56, sm: 64 }, zIndex: 4, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider',
          mt: { xs: -2, md: -3 }, mx: { xs: -2, md: -3 }, px: { xs: 2, md: 3 }, py: 0.5 }}>
          {phoneBar}
        </Box>
        {errorAlert}
        {phoneTrail}
        {phoneBody}
        {dialogs}
      </>
    )
  }

  // Otherwise the issue fills the height it is given (the dialog's, the side
  // panel's, or as a page the window's below the app's header: see Layout) and
  // what is under the bar scrolls: one column, or the issue and its fields
  // each on their own. A window too short to share scrolls whole.
  const filling = (styles: object) => (onClose ? styles : { [FILLS_SCREEN]: styles })
  const column = { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }
  // Positioned, so nothing placed inside (a visually hidden input) escapes it.
  const scroller = { position: 'relative', minWidth: 0, pt: 2.5, pb: 3, ...filling({ overflowY: 'auto', overscrollBehavior: 'contain' }) }
  return (
    <Box sx={{ ...filling(column), ...(!onClose && { mt: -3, mx: -3 }) }}>
      <Box data-issue-header sx={{ flex: 'none', px: 3, pt: 1.5, pb: 1, borderBottom: 1, borderColor: 'divider',
        // For a window too short to share.
        ...(!onClose && { position: 'sticky', top: 64, zIndex: 4, bgcolor: 'background.paper' }) }}>
        {narrow ? phoneBar : header}
      </Box>
      {errorAlert && <Box sx={{ px: 3, flex: 'none' }}>{errorAlert}</Box>}
      {narrow ? (
        <Box sx={{ ...scroller, flex: '1 1 auto', minHeight: 0, px: 3, pt: 1 }}>
          {phoneTrail}
          {phoneBody}
        </Box>
      ) : (
        <Box sx={{ display: 'flex', ...filling({ flex: '1 1 auto', minHeight: 0 }) }}>
          <Box data-issue-main sx={{ ...scroller, flex: '1 1 0', pl: 3, pr: 2 }}>
            <Stack spacing={3}>
              <Box>
                {titleBlock}
                {quickAddBar}
              </Box>
              {descriptionBlock}
              {sections}
              {activity}
            </Stack>
          </Box>
          <Box data-issue-fields sx={{ ...scroller, flex: 'none', width: onClose ? '34%' : { lg: '34%', xl: '25%' }, pl: 2, pr: 3 }}>
            <Stack spacing={3}>
              {statusBlock}
              {fieldsGrid}
              {development}
              <Divider />
              {stamps}
            </Stack>
          </Box>
        </Box>
      )}
      {dialogs}
    </Box>
  )
}
