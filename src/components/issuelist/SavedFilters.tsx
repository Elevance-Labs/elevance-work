// Saved filters: the menu that opens, pins, shares and deletes them, and the
// one open now (`?saved=<id>`), which its owner can save changes to. One
// keeps the list as it stood: filter, sort, grouping and columns. Its owner
// says who sees it; a pin is each person's own (usePinnedViews).
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material'
import BookmarkBorderIcon from '@mui/icons-material/BookmarkBorder'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import FolderSharedOutlinedIcon from '@mui/icons-material/FolderSharedOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlined'
import PushPinIcon from '@mui/icons-material/PushPin'
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined'
import { useMe } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/constants'
import { filterFromQuery, filterToQuery, isEmptyFilter, viewSearch, type IssueFilter } from '../../lib/filters'
import type { FilterVisibility, SavedFilter } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { emitItemChange } from '../../workspace/itemEvents'
import { setPinned, usePinnedViews } from '../../workspace/usePinnedViews'
import { ConfirmDialog, FormDialog } from '../common'
import { PeoplePicker } from '../pickers'

const ICONS = { private: LockOutlinedIcon, people: PeopleOutlineIcon, projects: FolderSharedOutlinedIcon }

function useProjectNames() {
  const { projectById } = useWorkspace()
  return (ids: string[]) => ids.map((id) => projectById(id)?.name).filter(Boolean).join(', ')
}

interface Sharing {
  name: string
  visibility: FilterVisibility
  shared_with: string[]
}

/** Name a filter and say who sees it. `projectIds` are the ones it filters by. */
function FilterDialog({ title, initial, projectIds, onSave, onClose }: {
  title: string
  initial: Sharing
  projectIds: string[]
  onSave: (s: Sharing) => Promise<string | null>
  onClose: () => void
}) {
  const me = useMe()
  const { profiles } = useWorkspace()
  const names = useProjectNames()(projectIds)
  const [form, setForm] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)

  async function save() {
    if (saving.current) return
    if (!form.name.trim()) return setError('Give it a name.')
    if (form.visibility === 'people' && !form.shared_with.length) return setError('Choose who can see it.')
    if (form.visibility === 'projects' && !names) return setError('Filter by a project first, to share the filter with its people.')
    saving.current = true
    setBusy(true)
    const e = await onSave({ ...form, name: form.name.trim(), shared_with: form.visibility === 'people' ? form.shared_with : [] })
    saving.current = false
    setBusy(false)
    if (e) setError(e)
    else onClose()
  }

  return (
    <FormDialog open title={title} busy={busy} error={error} maxWidth="xs" onSubmit={save} onClose={onClose}>
      <TextField label="Name" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} slotProps={{ htmlInput: { maxLength: 80 } }} />
      <TextField select label="Who can see it" value={form.visibility} onChange={(e) => { setError(null); setForm({ ...form, visibility: e.target.value as FilterVisibility }) }}
        helperText={form.visibility === 'projects'
          ? names ? `Everyone who can see ${names}. It follows the projects in the filter.` : 'The filter names no project yet.'
          : 'They see only the issues they already have access to.'}>
        <MenuItem value="private">Only me</MenuItem>
        <MenuItem value="people">Specific people</MenuItem>
        <MenuItem value="projects" disabled={!names && form.visibility !== 'projects'}>People on the filtered projects</MenuItem>
      </TextField>
      {form.visibility === 'people' && (
        <PeoplePicker label="People" value={form.shared_with} options={profiles.filter((p) => p.active && p.id !== me.id)}
          onChange={(shared_with) => setForm({ ...form, shared_with })} />
      )}
    </FormDialog>
  )
}

export default function SavedFilters({ filter, savedId, onOpen }: {
  filter: IssueFilter
  // The saved filter the address says is open.
  savedId: string | null
  /** Shows a saved filter's list (or, with only an id, marks what's shown as it; null: as none). */
  onOpen: (id: string | null, filter?: IssueFilter) => void
}) {
  const me = useMe()
  const { profileById } = useWorkspace()
  const projectNames = useProjectNames()
  const [saved, setSaved] = useState<SavedFilter[]>([])
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [dialog, setDialog] = useState<'new' | SavedFilter | null>(null)
  const [deleting, setDeleting] = useState<SavedFilter | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pinned = new Set(usePinnedViews().map((v) => v.filter_id))

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('saved_filters').select('*').order('name')
    if (e) return setError(errorMessage(e))
    setSaved((data ?? []) as SavedFilter[])
  }, [])
  useEffect(() => {
    load()
  }, [load])

  // The navigation shows pinned ones by name and filter.
  const changed = () => {
    emitItemChange('view')
    return load()
  }

  async function add(s: Sharing) {
    const { data, error: e } = await supabase.from('saved_filters').insert({ ...s, query: filterToQuery(filter) }).select('id').single()
    if (e) return errorMessage(e)
    await changed()
    onOpen((data as { id: string }).id)
    return null
  }

  async function update(id: string, values: Partial<Sharing> & { query?: SavedFilter['query'] }) {
    const { error: e } = await supabase.from('saved_filters').update(values).eq('id', id)
    if (e) return errorMessage(e)
    await changed()
    return null
  }

  // One write at a time; what goes wrong is said above the list.
  async function act(what: string, write: () => Promise<string | null>) {
    if (busy) return
    setBusy(what)
    setError(await write())
    setBusy(null)
  }

  async function remove(s: SavedFilter) {
    const { error: e } = await supabase.from('saved_filters').delete().eq('id', s.id)
    setDeleting(null)
    if (e) return errorMessage(e)
    if (s.id === savedId) onOpen(null)
    // Its pins go with it.
    await changed()
    return null
  }

  const active = saved.find((s) => s.id === savedId)
  const mine = active?.owner_id === me.id
  const edited = !!active && viewSearch(active.query) !== viewSearch(filterToQuery(filter))
  const who = (s: SavedFilter) => {
    const owner = s.owner_id === me.id ? '' : profileById(s.owner_id)?.full_name ?? ''
    if (owner || s.visibility === 'private') return owner
    return s.visibility === 'people' ? `Shared with ${s.shared_with.length} ${s.shared_with.length === 1 ? 'person' : 'people'}`
      : `People on ${projectNames(s.project_ids)}`
  }

  return (
    <>
      <Button size="small" color="inherit" startIcon={<BookmarkBorderIcon />} aria-haspopup="menu" onClick={(e) => setMenu(e.currentTarget)} sx={{ height: 34 }}>
        Saved filters
      </Button>
      {active && (
        <Stack direction="row" spacing={0.5} data-saved-filter sx={{ alignItems: 'center', minWidth: 0 }}>
          <Typography variant="body2" noWrap sx={{ fontWeight: 600, maxWidth: 240 }}>{active.name}</Typography>
          {edited && <Typography variant="body2" sx={{ color: 'text.secondary' }}>(edited)</Typography>}
          {edited && mine && (
            <Button size="small" loading={busy === 'save'} onClick={() => act('save', () => update(active.id, { query: filterToQuery(filter) }))}>Save changes</Button>
          )}
          {edited && <Button size="small" color="inherit" onClick={() => onOpen(active.id, filterFromQuery(active.query))}>Undo</Button>}
        </Stack>
      )}
      {error && <Alert severity="error" onClose={() => setError(null)} sx={{ width: '100%', order: 1 }}>{error}</Alert>}
      <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} slotProps={{ paper: { sx: { minWidth: 300, maxWidth: '92vw' } } }}>
        <MenuItem disabled={isEmptyFilter(filter, [])} onClick={() => { setMenu(null); setDialog('new') }}>
          <ListItemText primary="Save as a new filter…" />
        </MenuItem>
        <Divider />
        {!saved.length && <MenuItem disabled><ListItemText primary="No saved filters yet" /></MenuItem>}
        {saved.map((s) => {
          const Icon = ICONS[s.visibility]
          const on = pinned.has(s.id)
          return (
            <MenuItem key={s.id} selected={s.id === savedId} onClick={() => { setMenu(null); onOpen(s.id, filterFromQuery(s.query)) }}>
              <ListItemIcon><Icon fontSize="small" /></ListItemIcon>
              <ListItemText primary={s.name} secondary={who(s) || null} slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }} />
              <Box sx={{ ml: 1, whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                <Tooltip title={on ? 'Unpin from your navigation' : 'Pin to your navigation'}>
                  <IconButton size="small" disabled={busy === s.id} aria-pressed={on} aria-label={`${on ? 'Unpin' : 'Pin'} ${s.name}`}
                    onClick={() => act(s.id, () => setPinned(s.id, !on))} sx={{ color: on ? 'primary.main' : undefined }}>
                    {on ? <PushPinIcon fontSize="small" /> : <PushPinOutlinedIcon fontSize="small" />}
                  </IconButton>
                </Tooltip>
                {s.owner_id === me.id && (
                  <>
                    <Tooltip title="Name and who can see it">
                      <IconButton size="small" aria-label={`Edit ${s.name}`} onClick={() => { setMenu(null); setDialog(s) }}><EditOutlinedIcon fontSize="small" /></IconButton>
                    </Tooltip>
                    <IconButton size="small" aria-label={`Delete ${s.name}`} onClick={() => { setMenu(null); setDeleting(s) }}><DeleteOutlineIcon fontSize="small" /></IconButton>
                  </>
                )}
              </Box>
            </MenuItem>
          )
        })}
      </Menu>
      {dialog === 'new' && (
        <FilterDialog title="Save filter" initial={{ name: '', visibility: 'private', shared_with: [] }} projectIds={filter.projects}
          onSave={add} onClose={() => setDialog(null)} />
      )}
      {dialog && dialog !== 'new' && (
        <FilterDialog title="Edit filter" initial={{ name: dialog.name, visibility: dialog.visibility, shared_with: dialog.shared_with }}
          projectIds={filterFromQuery(dialog.query).projects} onSave={(s) => update(dialog.id, s)} onClose={() => setDialog(null)} />
      )}
      <ConfirmDialog open={!!deleting} title="Delete filter?" destructive confirmLabel="Delete" busy={busy === 'delete'}
        message={`“${deleting?.name}” goes${deleting?.visibility === 'private' ? '' : ' for everyone who can see it'}, with any pins to it. No issue is affected.`}
        onConfirm={() => deleting && act('delete', () => remove(deleting))} onClose={() => setDeleting(null)} />
    </>
  )
}
