// The quick filter by person a board and the worklog share, as Jira's: one
// avatar per assignee of the issues shown (you first, then by name), pressed
// to keep only theirs, several at once; past the first few a "+N" menu holds
// the rest. Unassigned ('none') is its own avatar at the end: there when some
// issue is unassigned, or always with `unassigned`.
import { useState } from 'react'
import { Avatar, AvatarGroup, ListItemIcon, ListItemText, Menu, MenuItem, Stack, Tooltip } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined'
import { useMe } from '../auth/AuthProvider'
import { useWorkspace } from '../workspace/WorkspaceProvider'
import { PersonAvatar } from './common'

const SHOWN = 6
const SIZE = 30

export default function AssigneeFilter({
  assignees,
  value,
  onChange,
  unassigned = false,
}: {
  assignees: string[]
  value: string[]
  onChange: (ids: string[]) => void
  // Offer Unassigned even when nothing shown is unassigned.
  unassigned?: boolean
}) {
  const me = useMe()
  const { profileById } = useWorkspace()
  const [more, setMore] = useState<HTMLElement | null>(null)
  const name = (id: string) => profileById(id)?.full_name ?? ''
  const people = [...new Set(assignees.filter((id) => id !== 'none'))]
    .sort((a, b) => (a === me.id ? -1 : b === me.id ? 1 : name(a).localeCompare(name(b))))
  const withNone = unassigned || assignees.includes('none')
  if (!people.length && !withNone) return null

  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  // Room for the "+N" when not all fit.
  const shown = people.length > SHOWN ? people.slice(0, SHOWN - 1) : people
  const rest = people.slice(shown.length)
  const restOn = rest.filter((id) => value.includes(id)).length

  const pressable = (id: string) => {
    const p = id === 'none' ? null : profileById(id)
    const on = value.includes(id)
    const label = id === 'none' ? 'Unassigned' : id === me.id ? `${p?.full_name ?? 'You'} (you)` : p?.full_name ?? 'Someone'
    return (
      <Tooltip key={id} title={label}>
        <Avatar component="button" aria-pressed={on} aria-label={`Only ${id === 'none' ? 'unassigned' : p?.full_name ?? 'them'}`}
          onClick={() => toggle(id)}
          sx={[{ p: 0, cursor: 'pointer', outline: on ? 2 : 0, outlineColor: 'primary.main', bgcolor: 'transparent',
            position: 'relative', zIndex: on ? 1 : 'auto', '&:hover': { zIndex: 2 } },
            // Unassigned, as Jira draws it: a person's outline on gray.
            id === 'none' && { width: SIZE, height: SIZE, border: 2, borderColor: 'background.default', bgcolor: 'action.selected',
              color: 'text.secondary', '&:hover': { bgcolor: 'action.focus' } }]}>
          {id === 'none' ? <PersonOutlinedIcon sx={{ fontSize: 20 }} /> : <PersonAvatar person={p} size={SIZE} />}
        </Avatar>
      </Tooltip>
    )
  }

  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      {(people.length > 0) && (
        <AvatarGroup max={people.length + 1} sx={{ '& .MuiAvatar-root': { width: SIZE, height: SIZE, border: 2, borderColor: 'background.default' } }}>
          {shown.map(pressable)}
          {rest.length > 0 && (
            <Tooltip title={`${rest.length} more`}>
              <Avatar component="button" aria-label={`${rest.length} more people`} aria-haspopup="menu" onClick={(e) => setMore(e.currentTarget)}
                sx={{ p: 0, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'text.primary', bgcolor: 'background.muted',
                  outline: restOn ? 2 : 0, outlineColor: 'primary.main' }}>
                +{rest.length}
              </Avatar>
            </Tooltip>
          )}
        </AvatarGroup>
      )}
      {withNone && pressable('none')}
      <Menu anchorEl={more} open={!!more} onClose={() => setMore(null)} slotProps={{ list: { dense: true, 'aria-label': 'More people' } }}>
        {rest.map((id) => (
          <MenuItem key={id} onClick={() => toggle(id)} selected={value.includes(id)}>
            <ListItemIcon><PersonAvatar person={profileById(id)} size={22} /></ListItemIcon>
            <ListItemText>{name(id)}</ListItemText>
            {value.includes(id) && <CheckIcon fontSize="small" sx={{ ml: 1 }} />}
          </MenuItem>
        ))}
      </Menu>
    </Stack>
  )
}
