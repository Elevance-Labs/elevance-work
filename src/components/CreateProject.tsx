// The Create project dialog (workspace admins, from the Work page): name,
// key (suggested from the name; fixed once made), where planned work goes
// (a Board, Cycles, or both), access. Every feature starts off: these two
// can be turned on here, the rest in Settings → Features.
// Made through project_create; opens the new project.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Box, FormControlLabel, FormGroup, FormHelperText, MenuItem, Switch, TextField, Typography } from '@mui/material'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/constants'
import type { Project, ProjectVisibility } from '../lib/types'
import { ALL_FEATURES } from '../lib/projectFeatures'
import { useWorkspace } from '../workspace/WorkspaceProvider'
import { PROJECT_KEY, suggestKey } from '../lib/projects'
import { FormDialog } from './common'

export default function CreateProject({ onClose }: { onClose: () => void }) {
  const { reload } = useWorkspace()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  const [keyTouched, setKeyTouched] = useState(false)
  const [board, setBoard] = useState(false)
  const [cycles, setCycles] = useState(false)
  const [visibility, setVisibility] = useState<ProjectVisibility>('private')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create() {
    if (!name.trim()) return setError('Give the project a name.')
    if (!PROJECT_KEY.test(key)) return setError('The key is 2–10 capital letters or digits, starting with a letter.')
    setBusy(true)
    setError(null)
    const { data, error: e } = await supabase.rpc('project_create', {
      p_key: key, p_name: name.trim(), p_visibility: visibility, p_description: description,
      p_disabled_features: ALL_FEATURES.filter((f) => !(f === 'board' && board) && !(f === 'cycles' && cycles)),
    })
    setBusy(false)
    if (e || !data) return setError(e?.code === '23505' ? `There is already a project with key ${key}.` : errorMessage(e))
    await reload()
    onClose()
    navigate(`/projects/${(data as Project).key}`)
  }

  return (
    <FormDialog open title="Create project" submitLabel="Create" busy={busy} error={error} onSubmit={create} onClose={onClose}>
      <TextField label="Name" required autoFocus value={name} onChange={(e) => {
        setName(e.target.value)
        if (!keyTouched) setKey(suggestKey(e.target.value))
      }} />
      <TextField label="Key" required value={key} onChange={(e) => { setKeyTouched(true); setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)) }}
        helperText={`Issues will be ${key || 'KEY'}-1, ${key || 'KEY'}-2… The key can't change later.`} />
      <Box>
        <Typography variant="body2">Where planned work goes</Typography>
        <FormGroup row>
          <FormControlLabel control={<Switch checked={board} onChange={(e) => setBoard(e.target.checked)} />} label="Board" />
          <FormControlLabel control={<Switch checked={cycles} onChange={(e) => setCycles(e.target.checked)} />} label="Cycles" />
        </FormGroup>
        <FormHelperText sx={{ mx: 0 }}>
          Issues wait in Triage and the worklog until an admin or manager pushes them on: to a board where work flows,
          or into cycles of a set length. Every other feature (timeline, calendar, tests, releases, docs) starts off;
          turn on what the project uses in Settings → Features.
        </FormHelperText>
      </Box>
      <TextField select label="Access" value={visibility} onChange={(e) => setVisibility(e.target.value as ProjectVisibility)}>
        <MenuItem value="private">Private: only its members</MenuItem>
        <MenuItem value="open">Open: everyone can read and comment</MenuItem>
      </TextField>
      <TextField label="Description" multiline minRows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
    </FormDialog>
  )
}
