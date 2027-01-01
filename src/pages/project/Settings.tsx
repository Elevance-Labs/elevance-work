// A project's settings, for its admins: details, the features it uses (and
// how long its cycles run), people, workflow, the board's columns, custom
// fields, data (its labels), test case lists, its Google Chat space, and archiving or deleting it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  ButtonBase,
  Checkbox,
  Chip,
  Divider,
  FormControlLabel,
  FormGroup,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import CancelIcon from '@mui/icons-material/Cancel'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import {
  CATEGORY_LABELS,
  CHAT_EVENT_LABELS,
  PROJECT_COLORS,
  PROJECT_ROLE_HELP,
  PROJECT_ROLE_LABELS,
  PROJECT_ROLES,
  errorMessage,
} from '../../lib/constants'
import type {
  BoardColumn,
  ChatEvent,
  Field,
  FieldKind,
  ProjectIntegrations,
  ProjectFeature,
  ProjectRole,
  ProjectStatus,
  ProjectVisibility,
  StatusCategory,
} from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { invalidateProjectMeta, useProjectMeta, type ProjectMeta } from '../../workspace/useProjectMeta'
import { ConfirmDialog, FormDialog, Loading, PersonName } from '../../components/common'
import { PersonPicker } from '../../components/pickers'
import { DragHandle, ReorderList, ReorderRow } from '../../components/Reorder'
import { useReorder } from '../../components/useReorder'
import { TokenManager } from '../../components/ApiTokens'
import { FEATURES, featureOn, withFeature } from '../../lib/projectFeatures'
import { boardColumns } from '../../lib/cycles'
import { everyMove, moveKey, movesToSave, stuckStatuses } from '../../lib/workflow'
import { PAGE_GAP } from '../../components/layoutContext'
import { useProject } from './projectContext'

type TabKey = 'details' | 'features' | 'people' | 'workflow' | 'board' | 'fields' | 'data' | 'tests' | 'chat' | 'danger'

const FIELD_KIND_LABELS: Record<FieldKind, string> = {
  text: 'Text',
  number: 'Number',
  date: 'Date',
  select: 'Choice (one)',
  multi_select: 'Choice (several)',
  user: 'Person',
  url: 'Link',
  checkbox: 'Checkbox',
}

function useSaver() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const run = async (fn: () => PromiseLike<{ error: { code?: string; message: string } | null }>) => {
    setBusy(true)
    setError(null)
    setSaved(false)
    const { error: e } = await fn()
    setBusy(false)
    if (e) {
      setError(errorMessage(e))
      return false
    }
    setSaved(true)
    return true
  }
  return { busy, error, saved, setError, run }
}

// The project's meta, and while it reloads after a change, what it was: a list
// being put in order stays on the page.
function useSteadyMeta(projectId: string) {
  const meta = useProjectMeta(projectId)
  const [last, setLast] = useState<{ projectId: string; meta: ProjectMeta } | null>(null)
  if (meta && meta !== last?.meta) setLast({ projectId, meta })
  return meta ?? (last?.projectId === projectId ? last.meta : null)
}

// The handle's column in a table put in order by dragging.
const handleCell = { width: 0, pl: 0.5, pr: 0 }

function Details() {
  const { project } = useProject()
  const { reload, profiles } = useWorkspace()
  const meta = useProjectMeta(project.id)
  const [form, setForm] = useState({
    name: project.name, description: project.description, visibility: project.visibility,
    lead_id: project.lead_id, color: project.color,
  })
  const s = useSaver()
  const members = profiles.filter((p) => meta?.members.some((m) => m.profile_id === p.id))

  async function save() {
    if (await s.run(() => supabase.from('projects').update({ ...form, name: form.name.trim() }).eq('id', project.id))) await reload()
  }

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 560 }}>
      <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
      <TextField label="Key" value={project.key} disabled helperText="Keys never change: they're in every issue key and shared link." />
      <TextField label="Description" multiline minRows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <TextField select label="Access" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value as ProjectVisibility })}
        helperText={form.visibility === 'open' ? 'Everyone in the workspace can read it and comment; members edit.' : 'Only its members (and workspace admins) can see it.'}>
        <MenuItem value="private">Private</MenuItem>
        <MenuItem value="open">Open to the workspace</MenuItem>
      </TextField>
      <PersonPicker label="Project lead" value={form.lead_id} options={members} noneLabel="No lead" onChange={(id) => setForm({ ...form, lead_id: id })} />
      <Box>
        <Typography variant="body2" sx={{ mb: 1 }}>Colour</Typography>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
          {PROJECT_COLORS.map((c) => (
            <ButtonBase key={c} aria-label={`Colour ${c}`} aria-pressed={form.color === c} onClick={() => setForm({ ...form, color: c })}
              sx={{ width: 28, height: 28, borderRadius: 1, bgcolor: c, outline: form.color === c ? 3 : 0, outlineColor: 'primary.main', outlineOffset: 2 }} />
          ))}
        </Stack>
      </Box>
      {s.error && <Alert severity="error">{s.error}</Alert>}
      {s.saved && <Alert severity="success">Saved.</Alert>}
      <Box><Button variant="contained" onClick={save} loading={s.busy}>Save</Button></Box>
    </Stack>
  )
}

// Each switch saves at once. Off only hides a part: its data stays.
function Features() {
  const { project } = useProject()
  const { reload } = useWorkspace()
  const [saving, setSaving] = useState<ProjectFeature | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function update(feature: ProjectFeature, values: Record<string, unknown>) {
    setSaving(feature)
    setError(null)
    const { error: e } = await supabase.from('projects').update(values).eq('id', project.id)
    if (e) setError(errorMessage(e))
    else {
      await reload()
      // Cycles turned on start (or catch up) as the project's meta reloads.
      await invalidateProjectMeta(project.id)
    }
    setSaving(null)
  }
  const toggle = (feature: ProjectFeature, on: boolean) => update(feature, { disabled_features: withFeature(project, feature, on) })

  return (
    <Stack spacing={2} sx={{ maxWidth: 560 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        Turn off what this project doesn't use: its tab goes for everyone. Nothing is deleted; turning it back on brings it all back.
        Triage and the worklog are always there.
      </Typography>
      <Paper variant="outlined">
        {FEATURES.map((f, i) => {
          const on = featureOn(project, f.key)
          return (
            <Box key={f.key} sx={{ px: 2, py: 1.25, borderTop: i ? 1 : 0, borderColor: 'divider' }}>
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>{f.label}</Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>{f.help}</Typography>
                </Box>
                <Switch checked={on} disabled={saving !== null} onChange={(e) => toggle(f.key, e.target.checked)}
                  slotProps={{ input: { 'aria-label': f.label } }} />
              </Stack>
              {f.key === 'cycles' && on && (
                <TextField select size="small" label="Each cycle runs" value={project.cycle_weeks} disabled={saving !== null} sx={{ mt: 1.5, minWidth: 180 }}
                  helperText="A new length starts with the upcoming cycle; the current one keeps its dates."
                  onChange={(e) => update('cycles', { cycle_weeks: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((w) => <MenuItem key={w} value={w}>{w} week{w === 1 ? '' : 's'}</MenuItem>)}
                </TextField>
              )}
            </Box>
          )
        })}
      </Paper>
      {saving && <Typography variant="caption" sx={{ color: 'text.secondary' }}>Saving…</Typography>}
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
    </Stack>
  )
}

function People() {
  const { project } = useProject()
  const { profiles, profileById, reload } = useWorkspace()
  const meta = useProjectMeta(project.id)
  const [adding, setAdding] = useState<string | null>(null)
  const [role, setRole] = useState<ProjectRole>('member')
  const s = useSaver()
  if (!meta) return <Loading />
  const members = [...meta.members].sort((a, b) => (profileById(a.profile_id)?.full_name ?? '').localeCompare(profileById(b.profile_id)?.full_name ?? ''))
  const candidates = profiles.filter((p) => p.active && !meta.members.some((m) => m.profile_id === p.id))

  const after = async () => {
    await invalidateProjectMeta(project.id)
    await reload()
  }

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2, maxWidth: 720 }}>
        <Box sx={{ flexGrow: 1 }}>
          <PersonPicker label="Add a person" value={adding} options={candidates} noneLabel="Choose someone" onChange={setAdding} />
        </Box>
        <TextField select label="Role" value={role} onChange={(e) => setRole(e.target.value as ProjectRole)} sx={{ minWidth: 140 }}>
          {PROJECT_ROLES.map((r) => <MenuItem key={r} value={r}>{PROJECT_ROLE_LABELS[r]}</MenuItem>)}
        </TextField>
        <Button variant="contained" disabled={!adding} loading={s.busy} onClick={async () => {
          if (adding && await s.run(() => supabase.from('project_members').insert({ project_id: project.id, profile_id: adding, role }))) {
            setAdding(null)
            await after()
          }
        }}>Add</Button>
      </Stack>
      {s.error && <Alert severity="error" sx={{ mb: 2 }}>{s.error}</Alert>}
      <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
        <Table size="small">
          <TableHead><TableRow><TableCell>Person</TableCell><TableCell>Role</TableCell><TableCell /></TableRow></TableHead>
          <TableBody>
            {members.map((m) => (
              <TableRow key={m.profile_id}>
                <TableCell><PersonName person={profileById(m.profile_id)} /></TableCell>
                <TableCell>
                  <TextField select value={m.role} slotProps={{ htmlInput: { 'aria-label': `Role of ${profileById(m.profile_id)?.full_name}` } }}
                    onChange={async (e) => {
                      if (await s.run(() => supabase.from('project_members').update({ role: e.target.value }).eq('project_id', project.id).eq('profile_id', m.profile_id))) await after()
                    }}>
                    {PROJECT_ROLES.map((r) => <MenuItem key={r} value={r}>{PROJECT_ROLE_LABELS[r]}</MenuItem>)}
                  </TextField>
                </TableCell>
                <TableCell align="right">
                  <Tooltip title="Remove from the project">
                    <IconButton aria-label={`Remove ${profileById(m.profile_id)?.full_name}`} onClick={async () => {
                      if (await s.run(() => supabase.from('project_members').delete().eq('project_id', project.id).eq('profile_id', m.profile_id))) await after()
                    }}><DeleteOutlineIcon /></IconButton>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>
      <Stack spacing={0.5} sx={{ mt: 2 }}>
        {PROJECT_ROLES.map((r) => (
          <Typography key={r} variant="caption" sx={{ color: 'text.secondary' }}><strong>{PROJECT_ROLE_LABELS[r]}</strong>: {PROJECT_ROLE_HELP[r]}</Typography>
        ))}
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>Workspace admins are admins of every project.</Typography>
      </Stack>
    </Box>
  )
}

// The workflow builder: which status an issue may move to from each one. Open
// (any to any) unless restricted; restricting starts from every move, so
// nothing is blocked until it's unticked. Saved all at once.
function WorkflowMoves() {
  const { project } = useProject()
  const { statusesOf, reload } = useWorkspace()
  const meta = useProjectMeta(project.id)
  const statuses = statusesOf(project.id)
  const saved = (meta?.transitions ?? []).map((t) => moveKey(t.from_status_id, t.to_status_id))
  const [restricted, setRestricted] = useState(project.restricted_workflow)
  const [moves, setMoves] = useState<string[] | null>(null)
  const s = useSaver()
  // Until edited, what's saved (or, if nothing is, every move).
  const current = moves ?? (saved.length ? saved : everyMove(statuses))
  const dirty = restricted !== project.restricted_workflow || (moves !== null && moves.slice().sort().join() !== saved.slice().sort().join())
  const toggle = (key: string) => setMoves(current.includes(key) ? current.filter((k) => k !== key) : [...current, key])
  const { unreachable, deadEnds } = stuckStatuses(current, statuses)

  async function save() {
    if (await s.run(() => supabase.rpc('project_workflow_save', {
      p_project: project.id, p_restricted: restricted, p_moves: movesToSave(current, statuses),
    }))) {
      setMoves(null)
      await Promise.all([reload(), invalidateProjectMeta(project.id)])
    }
  }

  if (!meta) return null
  return (
    <Box sx={{ mt: 4 }} data-workflow-moves>
      <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>Moves</Typography>
      <FormControlLabel sx={{ mt: 0.5 }} label="Only allow the moves ticked below"
        control={<Switch checked={restricted} onChange={(e) => setRestricted(e.target.checked)} />} />
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }}>
        {restricted
          ? 'An issue moves only from a status (a row) to one ticked in its row, everywhere: the board, cycles and the issue itself.'
          : 'Any status can move to any other. Turn this on to choose the moves.'}
      </Typography>
      {restricted && (
        <>
          <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
            <Table size="small" aria-label="Allowed moves">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>From ╲ To</TableCell>
                  {statuses.map((to) => <TableCell key={to.id} align="center" sx={{ whiteSpace: 'nowrap' }}>{to.name}</TableCell>)}
                </TableRow>
              </TableHead>
              <TableBody>
                {statuses.map((from) => (
                  <TableRow key={from.id} data-from={from.name}>
                    <TableCell sx={{ whiteSpace: 'nowrap', fontWeight: 500 }}>{from.name}</TableCell>
                    {statuses.map((to) => (
                      <TableCell key={to.id} align="center" padding="checkbox">
                        {from.id === to.id ? (
                          <Typography variant="body2" sx={{ color: 'text.disabled' }}>—</Typography>
                        ) : (
                          <Checkbox size="small" checked={current.includes(moveKey(from.id, to.id))} onChange={() => toggle(moveKey(from.id, to.id))}
                            slotProps={{ input: { 'aria-label': `${from.name} to ${to.name}` } }} />
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <Button size="small" onClick={() => setMoves(everyMove(statuses))}>Allow all</Button>
            <Button size="small" onClick={() => setMoves([])}>Clear</Button>
          </Stack>
          {(unreachable.length > 0 || deadEnds.length > 0) && (
            <Alert severity="warning" sx={{ mt: 1.5 }}>
              {unreachable.length > 0 && <>Nothing moves into {unreachable.map((x) => x.name).join(', ')}. </>}
              {deadEnds.length > 0 && <>Nothing leaves {deadEnds.map((x) => x.name).join(', ')}, and {deadEnds.length === 1 ? 'it isn’t' : 'they aren’t'} done.</>}
            </Alert>
          )}
        </>
      )}
      {s.error && <Alert severity="error" sx={{ mt: 1.5 }} onClose={() => s.setError(null)}>{s.error}</Alert>}
      <Stack direction="row" spacing={1.5} sx={{ mt: 1.5, alignItems: 'center' }}>
        <Button variant="contained" onClick={save} loading={s.busy} disabled={!dirty}>Save moves</Button>
        {s.saved && !dirty && <Typography variant="body2" sx={{ color: 'text.secondary' }}>Saved.</Typography>}
      </Stack>
    </Box>
  )
}

// A status's column: one of the board's, a new one of its own (a new status
// only: the database makes it), or none (off the board).
const NEW_COLUMN = 'new'
const NO_COLUMN = 'none'

function Workflow() {
  const { project } = useProject()
  const { statusesOf, reload } = useWorkspace()
  const meta = useProjectMeta(project.id)
  const statuses = statusesOf(project.id)
  const columns = [...(meta?.columns ?? [])].sort((a, b) => a.position - b.position)
  const [editing, setEditing] = useState<(Partial<ProjectStatus> & { column: string }) | null>(null)
  const [deleting, setDeleting] = useState<ProjectStatus | null>(null)
  const s = useSaver()

  async function save() {
    if (!editing?.name?.trim()) return s.setError('Give the status a name.')
    const values = { name: editing.name.trim(), category: editing.category ?? 'todo' }
    const column = editing.column === NEW_COLUMN ? {} : { column_id: editing.column === NO_COLUMN ? null : editing.column }
    const ok = await s.run(() => editing.id
      ? supabase.from('project_statuses').update({ ...values, ...column }).eq('id', editing.id)
      : supabase.from('project_statuses').insert({ ...values, ...column, project_id: project.id }))
    if (ok) {
      setEditing(null)
      await Promise.all([reload(), invalidateProjectMeta(project.id)])
    }
  }

  const sorting = useReorder(statuses, async (ids) => {
    if (await s.run(() => supabase.rpc('project_statuses_reorder', { p_project: project.id, p_ids: ids }))) await reload()
  })

  return (
    <Box sx={{ maxWidth: 720 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
        The statuses issues move through, in order: drag one by its handle to move it. Issues can move from any status to any other; the category decides what counts as done.
        Each sits in one of the board's columns (several can share one). Issues in Triage and the Worklog have no status: they take
        the first {CATEGORY_LABELS.todo} one when they go to the board or a cycle.
      </Typography>
      {s.error && !editing && <Alert severity="error" sx={{ mb: 2 }} onClose={() => s.setError(null)}>{s.error}</Alert>}
      <ReorderList items={sorting.items} disabled={sorting.saving} onReorder={sorting.reorder}>
        <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead><TableRow><TableCell sx={handleCell} /><TableCell>Status</TableCell><TableCell>Category</TableCell><TableCell>Board column</TableCell><TableCell /></TableRow></TableHead>
            <TableBody>
              {sorting.items.map((st) => (
                <ReorderRow key={st.id} id={st.id} component={TableRow}>
                  <TableCell sx={handleCell}><DragHandle name={st.name} /></TableCell>
                  <TableCell>{st.name}</TableCell>
                  <TableCell>{CATEGORY_LABELS[st.category]}</TableCell>
                  <TableCell sx={{ color: st.column_id ? undefined : 'text.secondary' }}>
                    {columns.find((c) => c.id === st.column_id)?.name ?? 'Not on the board'}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    <IconButton size="small" aria-label={`Edit ${st.name}`} onClick={() => { s.setError(null); setEditing({ ...st, column: st.column_id ?? NO_COLUMN }) }}><EditOutlinedIcon fontSize="small" /></IconButton>
                    <IconButton size="small" aria-label={`Delete ${st.name}`} onClick={() => setDeleting(st)}><DeleteOutlineIcon fontSize="small" /></IconButton>
                  </TableCell>
                </ReorderRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      </ReorderList>
      <Button sx={{ mt: 2 }} variant="outlined" onClick={() => { s.setError(null); setEditing({ category: 'in_progress', column: NEW_COLUMN }) }}>Add status</Button>
      <FormDialog open={!!editing} title={editing?.id ? 'Edit status' : 'New status'} busy={s.busy} error={s.error} maxWidth="xs"
        onSubmit={save} onClose={() => setEditing(null)}>
        <TextField label="Name" autoFocus value={editing?.name ?? ''} onChange={(e) => editing && setEditing({ ...editing, name: e.target.value })} />
        <TextField select label="Category" value={editing?.category ?? 'todo'} onChange={(e) => editing && setEditing({ ...editing, category: e.target.value as StatusCategory })}>
          {(['todo', 'in_progress', 'done'] as StatusCategory[]).map((c) => <MenuItem key={c} value={c}>{CATEGORY_LABELS[c]}</MenuItem>)}
        </TextField>
        <TextField select label="Board column" value={editing?.column ?? NEW_COLUMN} onChange={(e) => editing && setEditing({ ...editing, column: e.target.value })}
          helperText={editing?.column === NO_COLUMN ? 'Issues in this status won’t show on the board or in cycles.' : undefined}>
          {!editing?.id && <MenuItem value={NEW_COLUMN}>A new column of its own</MenuItem>}
          {columns.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
          {editing?.id && <MenuItem value={NO_COLUMN}>Not on the board</MenuItem>}
        </TextField>
      </FormDialog>
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.name}?`} destructive confirmLabel="Delete" busy={s.busy} error={s.error}
        message="Only a status no issue on the board or in a cycle is in can be deleted: move its issues first."
        onConfirm={async () => {
          if (deleting && await s.run(() => supabase.from('project_statuses').delete().eq('id', deleting.id))) {
            setDeleting(null)
            await reload()
          }
        }}
        onClose={() => { setDeleting(null); s.setError(null) }} />
      <WorkflowMoves />
    </Box>
  )
}

// The board's columns (shared by the Board and cycles), left to right: each
// holds one or more statuses; a status in none stays off the board.
function Board() {
  const { project } = useProject()
  const { statusesOf, reload } = useWorkspace()
  const meta = useSteadyMeta(project.id)
  const statuses = statusesOf(project.id)
  const columns = boardColumns(meta?.columns ?? [], statuses)
  const offBoard = statuses.filter((st) => !st.column_id)
  const [editing, setEditing] = useState<Partial<BoardColumn> | null>(null)
  const [deleting, setDeleting] = useState<BoardColumn | null>(null)
  const [statusMenu, setStatusMenu] = useState<{ anchor: HTMLElement; status: ProjectStatus } | null>(null)
  const s = useSaver()

  const refresh = () => Promise.all([reload(), invalidateProjectMeta(project.id)])

  async function save() {
    if (!editing?.name?.trim()) return s.setError('Give the column a name.')
    const values = { name: editing.name.trim(), wip_limit: editing.wip_limit || null }
    const ok = await s.run(() => editing.id
      ? supabase.from('board_columns').update(values).eq('id', editing.id)
      : supabase.from('board_columns').insert({ ...values, project_id: project.id }))
    if (ok) {
      setEditing(null)
      await refresh()
    }
  }

  const sorting = useReorder(columns, async (ids) => {
    if (await s.run(() => supabase.rpc('board_columns_reorder', { p_project: project.id, p_ids: ids }))) await refresh()
  })

  async function putStatus(status: ProjectStatus, columnId: string | null) {
    setStatusMenu(null)
    if (await s.run(() => supabase.from('project_statuses').update({ column_id: columnId }).eq('id', status.id))) await refresh()
  }

  const statusChip = (st: ProjectStatus) => (
    <Chip key={st.id} size="small" label={st.name} variant="outlined" onClick={(e) => setStatusMenu({ anchor: e.currentTarget, status: st })}
      aria-label={`Move ${st.name} to another column`} />
  )

  if (!meta) return <Loading />
  return (
    <Box sx={{ maxWidth: 720 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
        The columns of the board and of every cycle, left to right: drag one by its handle to move it. Put several statuses in one column to show them together;
        a card dropped there takes the column’s first status (or keeps its own). Click a status to move it.
      </Typography>
      {s.error && !editing && <Alert severity="error" sx={{ mb: 2 }} onClose={() => s.setError(null)}>{s.error}</Alert>}
      <ReorderList items={sorting.items} disabled={sorting.saving} onReorder={sorting.reorder}>
        <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead><TableRow><TableCell sx={handleCell} /><TableCell>Column</TableCell><TableCell>Statuses</TableCell><TableCell>WIP limit</TableCell><TableCell /></TableRow></TableHead>
            <TableBody>
              {sorting.items.map((c) => (
                <ReorderRow key={c.id} id={c.id} component={TableRow} data-board-column={c.name}>
                  <TableCell sx={handleCell}><DragHandle name={c.name} /></TableCell>
                  <TableCell>{c.name}</TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                      {c.statuses.length ? c.statuses.map(statusChip) : <Typography variant="caption" sx={{ color: 'text.secondary' }}>None yet</Typography>}
                    </Stack>
                  </TableCell>
                  <TableCell>{c.wip_limit ?? '—'}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    <IconButton size="small" aria-label={`Edit ${c.name}`} onClick={() => { s.setError(null); setEditing(c) }}><EditOutlinedIcon fontSize="small" /></IconButton>
                    <IconButton size="small" aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)}><DeleteOutlineIcon fontSize="small" /></IconButton>
                  </TableCell>
                </ReorderRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      </ReorderList>
      {offBoard.length > 0 && (
        <Stack direction="row" spacing={1} sx={{ mt: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>Not on the board:</Typography>
          {offBoard.map(statusChip)}
        </Stack>
      )}
      <Button sx={{ mt: 2 }} variant="outlined" onClick={() => { s.setError(null); setEditing({}) }}>Add column</Button>
      <Menu anchorEl={statusMenu?.anchor} open={!!statusMenu} onClose={() => setStatusMenu(null)}
        slotProps={{ list: { dense: true, 'aria-label': `Move ${statusMenu?.status.name ?? 'status'} to` } }}>
        {columns.map((c) => (
          <MenuItem key={c.id} disabled={statusMenu?.status.column_id === c.id} onClick={() => statusMenu && putStatus(statusMenu.status, c.id)}>
            {c.name}
          </MenuItem>
        ))}
        <MenuItem disabled={!statusMenu?.status.column_id} onClick={() => statusMenu && putStatus(statusMenu.status, null)}>Off the board</MenuItem>
      </Menu>
      <FormDialog open={!!editing} title={editing?.id ? 'Edit column' : 'New column'} busy={s.busy} error={s.error} maxWidth="xs"
        onSubmit={save} onClose={() => setEditing(null)}>
        <TextField label="Name" autoFocus value={editing?.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })}
          slotProps={{ htmlInput: { maxLength: 40 } }} />
        <TextField label="WIP limit" type="number" value={editing?.wip_limit ?? ''} helperText="The column turns red when it holds more. Leave empty for none."
          onChange={(e) => setEditing({ ...editing, wip_limit: e.target.value ? Number(e.target.value) : null })} slotProps={{ htmlInput: { min: 1 } }} />
      </FormDialog>
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.name}?`} destructive confirmLabel="Delete" busy={s.busy} error={s.error}
        message="Its statuses come off the board until you put them in another column. No issue changes."
        onConfirm={async () => {
          if (deleting && await s.run(() => supabase.from('board_columns').delete().eq('id', deleting.id))) {
            setDeleting(null)
            await refresh()
          }
        }}
        onClose={() => { setDeleting(null); s.setError(null) }} />
    </Box>
  )
}

function Fields() {
  const { project } = useProject()
  const { issueTypes, typeById } = useWorkspace()
  const meta = useSteadyMeta(project.id)
  const [editing, setEditing] = useState<Partial<Field> | null>(null)
  const [deleting, setDeleting] = useState<Field | null>(null)
  const s = useSaver()
  const fields = meta?.fields ?? []
  const sorting = useReorder(fields, async (ids) => {
    if (await s.run(() => supabase.rpc('fields_reorder', { p_project: project.id, p_ids: ids }))) await invalidateProjectMeta(project.id)
  })
  if (!meta) return <Loading />
  const choice = editing?.kind === 'select' || editing?.kind === 'multi_select'

  async function save() {
    if (!editing?.name?.trim()) return s.setError('Give the field a name.')
    const values = {
      name: editing.name.trim(),
      options: choice ? editing.options ?? [] : [],
      issue_type_ids: editing.issue_type_ids?.length ? editing.issue_type_ids : null,
      required: !!editing.required,
    }
    const ok = await s.run(() => editing.id
      ? supabase.from('fields').update(values).eq('id', editing.id)
      : supabase.from('fields').insert({ ...values, kind: editing.kind ?? 'text', project_id: project.id }))
    if (ok) {
      setEditing(null)
      await invalidateProjectMeta(project.id)
    }
  }

  return (
    <Box sx={{ maxWidth: 820 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
        Extra fields on this project's issues, shown in the create dialog and down the side of every issue, in this order: drag one by its
        handle to move it.
      </Typography>
      {s.error && !editing && <Alert severity="error" sx={{ mb: 2 }} onClose={() => s.setError(null)}>{s.error}</Alert>}
      {fields.length > 0 && (
        <ReorderList items={sorting.items} disabled={sorting.saving} onReorder={sorting.reorder}>
          <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead><TableRow><TableCell sx={handleCell} /><TableCell>Field</TableCell><TableCell>Kind</TableCell><TableCell>Applies to</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>
                {sorting.items.map((f) => (
                  <ReorderRow key={f.id} id={f.id} component={TableRow}>
                    <TableCell sx={handleCell}><DragHandle name={f.name} /></TableCell>
                    <TableCell>{f.name}{f.required && <Chip size="small" label="Required" sx={{ ml: 1 }} />}</TableCell>
                    <TableCell>{FIELD_KIND_LABELS[f.kind]}{f.options.length ? `: ${f.options.join(', ')}` : ''}</TableCell>
                    <TableCell>{f.issue_type_ids ? f.issue_type_ids.map((id) => typeById(id)?.name).join(', ') : 'Every type'}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <IconButton size="small" aria-label={`Edit ${f.name}`} onClick={() => { s.setError(null); setEditing(f) }}><EditOutlinedIcon fontSize="small" /></IconButton>
                      <IconButton size="small" aria-label={`Delete ${f.name}`} onClick={() => setDeleting(f)}><DeleteOutlineIcon fontSize="small" /></IconButton>
                    </TableCell>
                  </ReorderRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        </ReorderList>
      )}
      <Button sx={{ mt: 2 }} variant="outlined" onClick={() => { s.setError(null); setEditing({ kind: 'text', options: [] }) }}>Add field</Button>
      <FormDialog open={!!editing} title={editing?.id ? 'Edit field' : 'New field'} busy={s.busy} error={s.error} onSubmit={save} onClose={() => setEditing(null)}>
        <TextField label="Name" autoFocus value={editing?.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
        <TextField select label="Kind" value={editing?.kind ?? 'text'} disabled={!!editing?.id}
          helperText={editing?.id ? "A field's kind can't change." : undefined}
          onChange={(e) => setEditing({ ...editing, kind: e.target.value as FieldKind })}>
          {(Object.keys(FIELD_KIND_LABELS) as FieldKind[]).map((k) => <MenuItem key={k} value={k}>{FIELD_KIND_LABELS[k]}</MenuItem>)}
        </TextField>
        {choice && (
          <Autocomplete multiple freeSolo options={[]} value={editing?.options ?? []}
            onChange={(_, v) => setEditing({ ...editing, options: v.map((o) => o.trim()).filter(Boolean) })}
            renderInput={(params) => <TextField {...params} label="Options" placeholder="Type an option and press Enter" />} />
        )}
        <Autocomplete multiple options={issueTypes.filter((t) => !t.archived)} getOptionLabel={(t) => t.name}
          value={issueTypes.filter((t) => editing?.issue_type_ids?.includes(t.id))}
          onChange={(_, v) => setEditing({ ...editing, issue_type_ids: v.map((t) => t.id) })}
          renderInput={(params) => <TextField {...params} label="Applies to" placeholder={editing?.issue_type_ids?.length ? '' : 'Every type'} />} />
        {editing?.kind !== 'checkbox' && (
          <FormControlLabel control={<Checkbox checked={!!editing?.required} onChange={(e) => setEditing({ ...editing, required: e.target.checked })} />}
            label="Required when creating an issue" />
        )}
      </FormDialog>
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.name}?`} destructive confirmLabel="Delete" busy={s.busy}
        message="Its values on existing issues are dropped the next time each is saved."
        onConfirm={async () => {
          if (deleting && await s.run(() => supabase.from('fields').delete().eq('id', deleting.id))) {
            setDeleting(null)
            await invalidateProjectMeta(project.id)
          }
        }}
        onClose={() => setDeleting(null)} />
    </Box>
  )
}

// What the project's issues are described with. Labels are made on issues;
// here the ones no issue has any more are deleted.
function Data() {
  const { project } = useProject()
  const [unused, setUnused] = useState<string[] | null>(null)
  const [deletingAll, setDeletingAll] = useState(false)
  const s = useSaver()
  const { setError } = s
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('unused_labels', { p_project: project.id })
    if (error) setError(errorMessage(error))
    setUnused((was) => (data as string[] | null) ?? was ?? [])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id])
  useEffect(() => {
    load()
  }, [load])
  if (!unused) return <Loading />

  async function remove(names: string[]) {
    await s.run(async () => {
      // A hundred at a time: they go in the address.
      for (let i = 0; i < names.length; i += 100) {
        const { error } = await supabase.from('project_labels').delete().eq('project_id', project.id).in('name', names.slice(i, i + 100))
        if (error) return { error }
      }
      return { error: null }
    })
    setDeletingAll(false)
    await load()
  }

  return (
    <Box sx={{ maxWidth: 640 }}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 0.5 }}>
        <Typography variant="subtitle1" component="h2" sx={{ flexGrow: 1 }}>Unused labels</Typography>
        {unused.length > 1 && <Button size="small" color="error" disabled={s.busy} onClick={() => setDeletingAll(true)}>Delete all</Button>}
      </Stack>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
        Labels are made by typing them on an issue, and suggested from then on. The ones no issue has any more are here, to delete.
      </Typography>
      {s.error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => s.setError(null)}>{s.error}</Alert>}
      {unused.length === 0 ? (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>Every label is in use.</Typography>
      ) : (
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }} role="list" aria-label="Unused labels">
          {unused.map((l) => (
            <Chip key={l} role="listitem" label={l} variant="outlined" disabled={s.busy} onDelete={() => remove([l])}
              deleteIcon={<CancelIcon role="button" aria-label={`Delete ${l}`} />} />
          ))}
        </Stack>
      )}
      <ConfirmDialog open={deletingAll} title="Delete all unused labels?" destructive confirmLabel="Delete" busy={s.busy}
        message="They are no longer suggested. No issue changes, and typing one on an issue makes it again."
        onConfirm={() => remove(unused)} onClose={() => setDeletingAll(false)} />
    </Box>
  )
}

/** A list typed as chips: Enter adds, the chip's cross removes; spelt as typed. */
function ListInput({ label, value, onChange, helperText }: { label: string; value: string[]; onChange: (v: string[]) => void; helperText: string }) {
  return (
    <Autocomplete
      multiple
      freeSolo
      options={[]}
      value={value}
      onChange={(_, items) => {
        const out: string[] = []
        for (const raw of items) {
          const item = raw.trim().replace(/\s+/g, ' ').slice(0, 40)
          if (item && !out.some((x) => x.toLowerCase() === item.toLowerCase())) out.push(item)
        }
        onChange(out)
      }}
      renderValue={(items, getItemProps) =>
        items.map((item, index) => {
          const { key, ...itemProps } = getItemProps({ index })
          return <Chip key={key} {...itemProps} size="small" label={item} />
        })
      }
      renderInput={(params) => <TextField {...params} label={label} placeholder="Type and press Enter" helperText={helperText} />}
    />
  )
}

function Tests() {
  const { project } = useProject()
  const { reload } = useWorkspace()
  const [types, setTypes] = useState(project.test_types)
  const [levels, setLevels] = useState(project.test_levels)
  const [environments, setEnvironments] = useState(project.test_environments)
  const s = useSaver()

  async function save() {
    const values = { test_types: types, test_levels: levels, test_environments: environments }
    if (await s.run(() => supabase.from('projects').update(values).eq('id', project.id))) await reload()
  }

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 640 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        What this project's test cases can be. A case keeps a type or level taken off the list; it just can't be chosen again.
      </Typography>
      <ListInput label="Types" value={types} onChange={setTypes} helperText="Functional, UI, Negative…" />
      <ListInput label="Levels" value={levels} onChange={setLevels}
        helperText="Smoke, Regression…: a level is what a run picks its cases by." />
      <ListInput label="Environments" value={environments} onChange={setEnvironments}
        helperText="Where results are recorded: Local, Dev, Staging, Prod…" />
      {s.error && <Alert severity="error">{s.error}</Alert>}
      {s.saved && <Alert severity="success">Saved.</Alert>}
      <Box><Button variant="contained" onClick={save} loading={s.busy}>Save</Button></Box>
      <Divider sx={{ pt: 1 }} />
      <Typography variant="subtitle1">CI tokens</Typography>
      <TokenManager projectId={project.id} ci />
    </Stack>
  )
}

const ALL_CHAT_EVENTS = Object.keys(CHAT_EVENT_LABELS) as ChatEvent[]

function Chat() {
  const { project } = useProject()
  const [row, setRow] = useState<ProjectIntegrations | null | undefined>(undefined)
  const [url, setUrl] = useState('')
  const [events, setEvents] = useState<ChatEvent[]>([])
  const s = useSaver()

  const load = useCallback(async () => {
    const { data } = await supabase.from('project_integrations').select('*').eq('project_id', project.id).maybeSingle()
    const r = (data as ProjectIntegrations | null) ?? null
    setRow(r)
    setUrl(r?.chat_webhook_url ?? '')
    setEvents(r?.chat_events ?? ['issue_created', 'status_changed', 'comment_added', 'cycle_started', 'cycle_completed', 'release_released'])
  }, [project.id])

  useEffect(() => {
    load()
  }, [load])

  if (row === undefined) return <Loading />

  async function save() {
    const values = { chat_webhook_url: url.trim() || null, chat_events: events }
    if (values.chat_webhook_url && !/^https:\/\/chat\.googleapis\.com\//.test(values.chat_webhook_url)) {
      return s.setError('That isn’t a Google Chat webhook address (it starts with https://chat.googleapis.com/).')
    }
    const ok = await s.run(() => row
      ? supabase.from('project_integrations').update(values).eq('project_id', project.id)
      : supabase.from('project_integrations').insert({ ...values, project_id: project.id }))
    if (ok) load()
  }

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 640 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        Post this project's news to a Google Chat space. In the space: <em>Apps &amp; integrations → Webhooks → Add webhook</em>, then paste its
        address here. Each issue gets its own thread in the space.
      </Typography>
      <TextField label="Webhook URL" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://chat.googleapis.com/v1/spaces/…"
        helperText="Anyone with this address can post into the space, so only project admins can see it." />
      <FormGroup>
        {ALL_CHAT_EVENTS.map((ev) => (
          <FormControlLabel key={ev} label={CHAT_EVENT_LABELS[ev]} control={
            <Checkbox checked={events.includes(ev)} onChange={(e) => setEvents((xs) => (e.target.checked ? [...xs, ev] : xs.filter((x) => x !== ev)))} />
          } />
        ))}
      </FormGroup>
      {s.error && <Alert severity="error">{s.error}</Alert>}
      {s.saved && <Alert severity="success">Saved.</Alert>}
      <Box><Button variant="contained" onClick={save} loading={s.busy}>Save</Button></Box>
    </Stack>
  )
}

function Danger() {
  const { project } = useProject()
  const { isAdmin } = useAuth()
  const { reload } = useWorkspace()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const s = useSaver()

  return (
    <Stack spacing={3} sx={{ maxWidth: 640 }}>
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Typography variant="subtitle1">{project.archived_at ? 'Unarchive' : 'Archive'} this project</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
          An archived project stays readable but can't be changed, and leaves the navigation.
        </Typography>
        <Button variant="outlined" loading={s.busy} onClick={async () => {
          if (await s.run(() => supabase.from('projects').update({ archived_at: project.archived_at ? null : new Date().toISOString() }).eq('id', project.id))) await reload()
        }}>{project.archived_at ? 'Unarchive' : 'Archive'}</Button>
      </Paper>
      {isAdmin && (
        <Paper variant="outlined" sx={{ p: 2.5, borderColor: 'error.light' }}>
          <Typography variant="subtitle1" color="error">Delete this project</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
            Deletes every issue, comment, cycle and release in it, for good. Linked Google files stay in Google Drive.
          </Typography>
          <Button color="error" variant="outlined" onClick={() => setConfirming(true)}>Delete project</Button>
        </Paper>
      )}
      {s.error && <Alert severity="error">{s.error}</Alert>}
      <FormDialog open={confirming} title={`Delete ${project.name}?`} submitLabel="Delete for good" busy={s.busy} error={s.error} maxWidth="xs"
        onSubmit={async () => {
          if (typed !== project.key) return s.setError(`Type ${project.key} to confirm.`)
          if (await s.run(() => supabase.from('projects').delete().eq('id', project.id))) {
            await reload()
            navigate('/work')
          }
        }}
        onClose={() => setConfirming(false)}>
        <Typography variant="body2">This can't be undone. Type <strong>{project.key}</strong> to confirm.</Typography>
        <TextField autoFocus value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} slotProps={{ htmlInput: { 'aria-label': 'Project key' } }} />
      </FormDialog>
    </Stack>
  )
}

export default function ProjectSettings() {
  const { project } = useProject()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as TabKey) || 'details'
  const wide = useMediaQuery(useTheme().breakpoints.up('md'))
  const root = useRef<HTMLDivElement>(null)
  const tabs: [TabKey, string][] = [
    ['details', 'Details'], ['features', 'Features'], ['people', 'People'], ['workflow', 'Workflow'], ['board', 'Board'], ['fields', 'Fields'], ['data', 'Data'],
    ...(featureOn(project, 'tests') ? [['tests', 'Tests'] as [TabKey, string]] : []),
    ['chat', 'Google Chat'], ['danger', 'Archive & delete'],
  ]
  // Another section starts from its top.
  const go = (k: TabKey) => {
    setParams({ tab: k }, { replace: true })
    const page = root.current?.closest('[data-project-page]')
    if (page) page.scrollTop = 0
  }
  return (
    <Box ref={root} sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '200px minmax(0, 1fr)' }, gap: { xs: 2, md: 4 }, alignItems: 'start' }}>
      {/* The sections: a menu down the left, in view as the section scrolls; on a phone a row of chips. */}
      {wide ? (
        <List component="nav" dense disablePadding aria-label="Settings sections" sx={{ position: 'sticky', top: `calc(var(--page-top) + ${PAGE_GAP}px)` }}>
          {tabs.map(([k, label]) => (
            <ListItemButton key={k} selected={k === tab} aria-current={k === tab ? 'page' : undefined} onClick={() => go(k)}
              sx={{ borderRadius: 1.5, mb: 0.25, '&.Mui-selected': { color: 'primary.main' } }}>
              <ListItemText primary={label} slotProps={{ primary: { variant: 'body2', noWrap: true, sx: { fontWeight: k === tab ? 600 : 400 } } }} />
            </ListItemButton>
          ))}
        </List>
      ) : (
        <Stack component="nav" direction="row" spacing={1} aria-label="Settings sections" sx={{ overflowX: 'auto', pb: 0.5 }}>
          {tabs.map(([k, label]) => (
            <Chip key={k} label={label} variant={k === tab ? 'filled' : 'outlined'} color={k === tab ? 'primary' : 'default'}
              aria-current={k === tab ? 'page' : undefined} onClick={() => go(k)} />
          ))}
        </Stack>
      )}
      <Box sx={{ minWidth: 0 }}>
        {tab === 'details' && <Details />}
        {tab === 'features' && <Features />}
        {tab === 'people' && <People />}
        {tab === 'workflow' && <Workflow />}
        {tab === 'board' && <Board />}
        {tab === 'fields' && <Fields />}
        {tab === 'data' && <Data />}
        {tab === 'tests' && featureOn(project, 'tests') && <Tests />}
        {tab === 'chat' && <Chat />}
        {tab === 'danger' && <Danger />}
      </Box>
    </Box>
  )
}
