// A project's saved filters, beside the Filter button on the Worklog, the
// Board and a cycle: one set for all three. The menu applies one, saves the
// Filter button's fields as they are now, renames, shares and deletes; the one
// applied (`?saved=<id>`) is on the button, and once changed can be saved or
// undone. They hold those fields only: the search, the avatars, Flagged and
// the grouping are neither saved nor touched by applying one.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Divider, FormControlLabel, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Stack, Switch, TextField, Tooltip } from '@mui/material'
import BookmarkIcon from '@mui/icons-material/Bookmark'
import BookmarkBorderIcon from '@mui/icons-material/BookmarkBorder'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlined'
import { useMe } from '../../auth/AuthProvider'
import { boardFilterCount, fieldsFromQuery, fieldsToQuery, sameFields, type BoardFilter } from '../../lib/boardFilter'
import { errorMessage } from '../../lib/constants'
import { can } from '../../lib/permissions'
import { supabase } from '../../lib/supabase'
import type { ProjectFilter } from '../../lib/types'
import { useProject } from '../../pages/project/projectContext'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { ConfirmDialog, FormDialog } from '../common'

type Naming = Pick<ProjectFilter, 'name' | 'shared'>

/** Name a filter and, where that's yours to say, whether the project shares it. */
function NameDialog({ title, initial, sharing, onSave, onClose }: {
  title: string
  initial: Naming
  sharing: boolean
  onSave: (n: Naming) => Promise<string | null>
  onClose: () => void
}) {
  const [form, setForm] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)

  async function save() {
    if (saving.current) return
    if (!form.name.trim()) return setError('Give it a name.')
    saving.current = true
    setBusy(true)
    const e = await onSave({ ...form, name: form.name.trim() })
    saving.current = false
    setBusy(false)
    if (e) setError(e)
    else onClose()
  }

  return (
    <FormDialog open title={title} busy={busy} error={error} maxWidth="xs" onSubmit={save} onClose={onClose}>
      <TextField label="Name" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} slotProps={{ htmlInput: { maxLength: 80 } }} />
      {sharing && (
        <FormControlLabel label="Share with everyone on the project"
          control={<Switch checked={form.shared} onChange={(e) => setForm({ ...form, shared: e.target.checked })} />} />
      )}
    </FormDialog>
  )
}

export default function ProjectFilters({ value, savedId, onOpen }: {
  // The Filter button's fields now.
  value: BoardFilter
  // The saved filter the address says is applied.
  savedId: string | null
  /** Applies a filter (or, with only an id, marks what's there as it; null: as none). */
  onOpen: (id: string | null, to?: BoardFilter) => void
}) {
  const me = useMe()
  const { project, role } = useProject()
  const { profileById } = useWorkspace()
  const [rows, setRows] = useState<ProjectFilter[]>([])
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [dialog, setDialog] = useState<'new' | ProjectFilter | null>(null)
  const [deleting, setDeleting] = useState<ProjectFilter | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('project_filters').select('*').eq('project_id', project.id).order('name')
    if (e) return setError(errorMessage(e))
    setRows((data ?? []) as ProjectFilter[])
  }, [project.id])
  useEffect(() => {
    load()
  }, [load])

  const saved = rows.filter((f) => f.project_id === project.id)
  const active = saved.find((f) => f.id === savedId)
  const edited = !!active && !sameFields(fieldsFromQuery(active.query), value)
  const inUse = boardFilterCount(value) > 0
  const shares = can.shareFilters(role)

  async function add(n: Naming) {
    const { data, error: e } = await supabase.from('project_filters')
      .insert({ ...n, project_id: project.id, query: fieldsToQuery(value) }).select('id').single()
    if (e) return errorMessage(e)
    await load()
    onOpen((data as { id: string }).id)
    return null
  }

  async function update(id: string, values: Partial<Naming> & { query?: ProjectFilter['query'] }) {
    // One deleted, or no longer yours to change, matches no row.
    const { data, error: e } = await supabase.from('project_filters').update(values).eq('id', id).select('id')
    if (e) return errorMessage(e)
    await load()
    return data?.length ? null : 'That filter can no longer be changed: it was deleted, or isn’t shared with you any more.'
  }

  async function saveChanges(f: ProjectFilter) {
    if (busy) return
    setBusy(true)
    setError(await update(f.id, { query: fieldsToQuery(value) }))
    setBusy(false)
  }

  async function remove(f: ProjectFilter) {
    if (busy) return
    setBusy(true)
    const { error: e } = await supabase.from('project_filters').delete().eq('id', f.id)
    setBusy(false)
    setDeleting(null)
    if (e) return setError(errorMessage(e))
    if (f.id === savedId) onOpen(null)
    await load()
  }

  const who = (f: ProjectFilter) => {
    if (!f.shared) return 'Only you'
    return f.created_by === me.id ? 'Shared by you' : `Shared by ${profileById(f.created_by)?.full_name ?? 'someone'}`
  }

  return (
    <>
      <Button variant="outlined" color={active ? 'primary' : 'inherit'} startIcon={active ? <BookmarkIcon /> : <BookmarkBorderIcon />}
        aria-haspopup="menu" aria-expanded={!!menu} aria-label={active ? `Saved filters: ${active.name}${edited ? ', edited' : ''}` : 'Saved filters'}
        // Others save theirs too.
        onClick={(e) => { setMenu(e.currentTarget); load() }}
        sx={{ height: 36, maxWidth: 260, ...(!active && { borderColor: 'divider', bgcolor: 'background.paper' }) }}>
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{active?.name ?? 'Saved'}</Box>
        {edited && <Box component="span" sx={{ ml: 0.5, flexShrink: 0, fontWeight: 400 }}>(edited)</Box>}
      </Button>
      {edited && (
        <Stack direction="row" spacing={0.5}>
          {/* Emptied, there's nothing to save. */}
          {inUse && can.editFilter(active, me, role) && <Button size="small" loading={busy} onClick={() => saveChanges(active)}>Save changes</Button>}
          <Button size="small" color="inherit" onClick={() => onOpen(active.id, fieldsFromQuery(active.query))}>Undo</Button>
        </Stack>
      )}
      {error && <Alert severity="error" onClose={() => setError(null)} sx={{ width: '100%', order: 1 }}>{error}</Alert>}
      <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} slotProps={{ paper: { sx: { minWidth: 280, maxWidth: '92vw' } } }}>
        {!saved.length && <MenuItem disabled><ListItemText primary="No saved filters yet" secondary="Choose some with Filter, then save them here" /></MenuItem>}
        {saved.map((f) => (
          <MenuItem key={f.id} selected={f.id === savedId} onClick={() => { setMenu(null); onOpen(f.id, fieldsFromQuery(f.query)) }}>
            <ListItemIcon>{f.shared ? <PeopleOutlineIcon fontSize="small" /> : <LockOutlinedIcon fontSize="small" />}</ListItemIcon>
            <ListItemText primary={f.name} secondary={who(f)} slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }} />
            {can.editFilter(f, me, role) && (
              <Box sx={{ ml: 1, whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                <Tooltip title={f.created_by === me.id && shares ? 'Rename or share' : 'Rename'}>
                  <IconButton size="small" aria-label={`Edit ${f.name}`} onClick={() => { setMenu(null); setDialog(f) }}><EditOutlinedIcon fontSize="small" /></IconButton>
                </Tooltip>
                <Tooltip title="Delete">
                  <IconButton size="small" aria-label={`Delete ${f.name}`} onClick={() => { setMenu(null); setDeleting(f) }}><DeleteOutlineIcon fontSize="small" /></IconButton>
                </Tooltip>
              </Box>
            )}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem disabled={!inUse} onClick={() => { setMenu(null); setDialog('new') }}>Save as a new filter…</MenuItem>
        {active && <MenuItem onClick={() => { setMenu(null); onOpen(null, {}) }}>Stop using “{active.name}”</MenuItem>}
      </Menu>
      {dialog && (
        <NameDialog title={dialog === 'new' ? 'Save filter' : 'Edit filter'}
          initial={dialog === 'new' ? { name: '', shared: shares } : { name: dialog.name, shared: dialog.shared }}
          // Only its creator says who has it.
          sharing={dialog === 'new' ? shares : dialog.created_by === me.id && (shares || dialog.shared)}
          onSave={(n) => (dialog === 'new' ? add(n) : update(dialog.id, n))} onClose={() => setDialog(null)} />
      )}
      <ConfirmDialog open={!!deleting} title="Delete filter?" destructive confirmLabel="Delete" busy={busy}
        message={`“${deleting?.name}” goes${deleting?.shared ? ' for everyone on the project' : ''}. No issue is affected.`}
        onConfirm={() => deleting && remove(deleting)} onClose={() => setDeleting(null)} />
    </>
  )
}
