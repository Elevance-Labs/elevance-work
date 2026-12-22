// Who is on a todo list, beside its name. Anyone on it adds people here (saved
// as they're picked, and told); only its owner takes them off. Leaving is in
// the list's own menu.
import { useState } from 'react'
import { Alert, AvatarGroup, Box, Button, CircularProgress, Popover, Stack, Tooltip, Typography } from '@mui/material'
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined'
import { useMe } from '../../auth/AuthProvider'
import { errorMessage } from '../../lib/constants'
import { supabase } from '../../lib/supabase'
import { isShared, peopleOn } from '../../lib/todos'
import type { Profile, TodoList } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { PersonAvatar, PersonName } from '../common'
import { PeoplePicker } from '../pickers'

export default function ListPeople({ list, onSaved }: { list: TodoList; onSaved: (l: TodoList) => void }) {
  const me = useMe()
  const { profiles, profileById } = useWorkspace()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  // What was just picked, until it's saved.
  const [saving, setSaving] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const mine = list.owner_id === me.id
  const people = peopleOn(list).map((id) => profileById(id)).filter((p): p is Profile => !!p)

  async function share(ids: string[]) {
    const added = ids.filter((id) => !list.shared_with.includes(id))
    if (saving) return
    setSaving(ids)
    setError(null)
    // Adding is by name, so it never undoes what someone else on the list just changed.
    const { data, error: e } = added.length ? await supabase.rpc('todo_list_add_people', { p_list: list.id, p_people: added })
      : await supabase.from('todo_lists').update({ shared_with: ids }).eq('id', list.id).select('*').single()
    setSaving(null)
    if (e || !data) return setError(errorMessage(e))
    onSaved(data as TodoList)
  }

  return (
    <>
      {isShared(list) ? (
        <Tooltip title={people.map((p) => p.full_name).join(', ')}>
          <Box component="button" type="button" aria-label={`People on ${list.name}`} onClick={(e) => setAnchor(e.currentTarget)}
            sx={{ border: 0, p: 0, bgcolor: 'transparent', cursor: 'pointer', display: 'inline-flex', flexShrink: 0 }}>
            <AvatarGroup max={5} sx={{ '& .MuiAvatar-root': { width: 26, height: 26, fontSize: 11 } }}>
              {people.map((p) => <PersonAvatar key={p.id} person={p} size={26} />)}
            </AvatarGroup>
          </Box>
        </Tooltip>
      ) : mine && (
        <Button size="small" startIcon={<PersonAddAltOutlinedIcon />} aria-label={`Share ${list.name}`} onClick={(e) => setAnchor(e.currentTarget)}>
          Share
        </Button>
      )}
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <Stack spacing={1.5} sx={{ p: 2, width: 340, maxWidth: '90vw' }} aria-busy={!!saving}>
          {mine ? (
            <>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                People you add see and work on the whole list, can be assigned its todos and can add others. Anyone you take off is unassigned.
              </Typography>
              <PeoplePicker label="People" value={saving ?? list.shared_with} onChange={share}
                options={profiles.filter((p) => p.active && p.id !== me.id)} />
            </>
          ) : (
            <>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {profileById(list.owner_id)?.full_name ?? 'Someone'} shares this list. Everyone on it can work on all of it and add people.
              </Typography>
              {people.map((p) => <PersonName key={p.id} person={p} />)}
              <PeoplePicker label="Add people" value={saving ?? []} onChange={share}
                options={profiles.filter((p) => p.active && !peopleOn(list).includes(p.id))} />
            </>
          )}
          {saving && (
            <Stack direction="row" spacing={1} role="status" sx={{ alignItems: 'center', color: 'text.secondary' }}>
              <CircularProgress size={14} /><Typography variant="caption">Saving…</Typography>
            </Stack>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Popover>
    </>
  )
}
