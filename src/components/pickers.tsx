// Inputs shared by the create dialog, the issue view and the filter bar.
import { useEffect, useState } from 'react'
import { Autocomplete, Box, Chip, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { useMe } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { ISSUE_COLUMNS, normaliseLabels, parseIssueKey } from '../lib/issues'
import { PRIORITIES, PRIORITY_LABELS } from '../lib/constants'
import { titlePatterns } from '../lib/search'
import type { Issue, IssuePriority, IssueType, Profile, ProjectStatus } from '../lib/types'
import { useWorkspace } from '../workspace/WorkspaceProvider'
import { PersonAvatar } from './common'
import { FlagMark, PriorityIcon, StatusLozenge, TypeIcon } from './IssueBits'
import { statusFieldSx } from './statusTint'

// You first, then everyone else in order: most often it's yourself you pick.
const youFirst = (people: Profile[], me: string) => [...people.filter((p) => p.id === me), ...people.filter((p) => p.id !== me)]

export function PersonPicker({
  label,
  value,
  options,
  onChange,
  disabled,
  allowNone = true,
  noneLabel = 'Unassigned',
  required,
  autoFocus,
}: {
  label: string
  value: string | null
  options: Profile[]
  onChange: (id: string | null) => void
  disabled?: boolean
  allowNone?: boolean
  noneLabel?: string
  required?: boolean
  autoFocus?: boolean
}) {
  const me = useMe()
  const { profileById } = useWorkspace()
  const selected = profileById(value) ?? null
  // Someone no longer assignable (left the project) still shows as chosen.
  const all = youFirst(selected && !options.some((o) => o.id === selected.id) ? [selected, ...options] : options, me.id)
  return (
    <Autocomplete
      value={selected}
      options={all}
      disabled={disabled}
      disableClearable={!allowNone}
      getOptionLabel={(p) => p.full_name}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      onChange={(_, p) => onChange(p?.id ?? null)}
      renderOption={({ key, ...props }, p) => (
        <Box component="li" key={key} {...props} sx={{ gap: 1 }}>
          <PersonAvatar person={p} size={24} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" noWrap>{p.full_name}</Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }} noWrap>{p.email}</Typography>
          </Box>
        </Box>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          required={required}
          autoFocus={autoFocus}
          placeholder={allowNone ? noneLabel : undefined}
          slotProps={{
            ...params.slotProps,
            input: { ...params.slotProps.input, startAdornment: <PersonAvatar person={selected} size={22} none={noneLabel} /> },
          }}
        />
      )}
    />
  )
}

export function PeoplePicker({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string
  value: string[]
  options: Profile[]
  onChange: (ids: string[]) => void
  disabled?: boolean
}) {
  const me = useMe()
  const { profileById } = useWorkspace()
  const selected = value.map((id) => profileById(id)).filter((p): p is Profile => !!p)
  return (
    <Autocomplete
      multiple
      value={selected}
      options={youFirst(options, me.id)}
      disabled={disabled}
      // No cross that takes everyone off at once: each has their own.
      disableClearable
      filterSelectedOptions
      getOptionLabel={(p) => p.full_name}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      onChange={(_, ps) => onChange(ps.map((p) => p.id))}
      renderValue={(ps, getItemProps) =>
        ps.map((p, index) => {
          const { key, ...itemProps } = getItemProps({ index })
          return <Chip key={key} {...itemProps} size="small" avatar={<PersonAvatar person={p} size={20} />} label={p.full_name} />
        })
      }
      renderInput={(params) => <TextField {...params} label={label} />}
    />
  )
}

/**
 * Labels, suggested as they are typed: a project's own (`projectId`, read at
 * the first letter), or those given. A new one is offered last, to create.
 */
export function LabelsInput({
  value,
  onChange,
  projectId,
  suggestions,
  label = 'Labels',
}: {
  value: string[]
  onChange: (labels: string[]) => void
  projectId?: string
  suggestions?: string[]
  label?: string
}) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  // The project's; null until they're read.
  const [names, setNames] = useState<string[] | null>(null)
  useEffect(() => setNames(null), [projectId])
  // Nothing is read, or shown, until something is typed; then once.
  const typing = normaliseLabels([input]).length > 0
  const wanted = !!projectId && typing && names === null
  useEffect(() => {
    if (!wanted) return
    let live = true
    supabase.from('project_labels').select('name').eq('project_id', projectId).order('name').then(({ data }) => {
      // Not read: labels can still be made.
      if (live) setNames(((data ?? []) as { name: string }[]).map((l) => l.name))
    })
    return () => {
      live = false
    }
  }, [wanted, projectId])
  const known = [...new Set([...(projectId ? names ?? [] : suggestions ?? []), ...value])]
  return (
    <Autocomplete
      multiple
      autoHighlight
      // As for people: taken off one by one, never all at once.
      disableClearable
      filterSelectedOptions
      forcePopupIcon={false}
      open={open && (typing || !projectId)}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      inputValue={input}
      onInputChange={(_, text) => setInput(text)}
      value={value}
      options={known}
      loading={wanted}
      noOptionsText="Type a label"
      filterOptions={(options, { inputValue }) => {
        // Until they're read, an existing one would be offered as new.
        if (wanted) return []
        // Found as it would be stored: "Front End" is front-end. The same one
        // first, then those that start with it.
        const typed = normaliseLabels([inputValue])[0] ?? ''
        if (!typed) return options
        const rank = (o: string) => (o === typed ? 0 : o.startsWith(typed) ? 1 : 2)
        const found = options.filter((o) => o.includes(typed)).sort((a, b) => rank(a) - rank(b))
        return known.includes(typed) ? found : [...found, typed]
      }}
      onChange={(_, labels) => {
        const next = normaliseLabels(labels)
        // One made here is suggested from now on, taken off again or not.
        setNames((was) => was && [...new Set([...was, ...next])])
        onChange(next)
      }}
      renderOption={({ key, ...props }, l) => (
        <Box component="li" key={key} {...props}>
          <Typography variant="body2" noWrap>{known.includes(l) ? l : projectId ? `Create “${l}”` : `“${l}”`}</Typography>
        </Box>
      )}
      renderValue={(labels, getItemProps) =>
        labels.map((l, index) => {
          const { key, ...itemProps } = getItemProps({ index })
          return <Chip key={key} {...itemProps} size="small" label={l} />
        })
      }
      // About five at a time, the next one showing there are more (rows are taller for a thumb).
      slotProps={{ listbox: { sx: { maxHeight: { xs: 260, sm: 180 } } } }}
      renderInput={(params) => <TextField {...params} label={label} placeholder={value.length ? '' : 'Type to find or create'} />}
    />
  )
}

export function StatusSelect({
  value,
  statuses,
  onChange,
  label = 'Status',
  disabled,
}: {
  value: string
  statuses: ProjectStatus[]
  onChange: (id: string) => void
  label?: string
  disabled?: boolean
}) {
  const status = statuses.find((s) => s.id === value)
  return (
    <TextField select label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} fullWidth
      sx={statusFieldSx(status?.category ?? 'todo')} slotProps={{ select: { renderValue: () => status?.name ?? '—' } }}>
      {statuses.map((s) => (
        <MenuItem key={s.id} value={s.id}>
          <StatusLozenge status={s} />
        </MenuItem>
      ))}
    </TextField>
  )
}

export function PrioritySelect({
  value,
  onChange,
  disabled,
}: {
  value: IssuePriority
  onChange: (p: IssuePriority) => void
  disabled?: boolean
}) {
  return (
    <TextField select label="Priority" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as IssuePriority)} fullWidth>
      {PRIORITIES.map((p) => (
        <MenuItem key={p} value={p}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <PriorityIcon priority={p} />
            <span>{PRIORITY_LABELS[p]}</span>
          </Stack>
        </MenuItem>
      ))}
    </TextField>
  )
}

export function TypeSelect({
  value,
  types,
  onChange,
  disabled,
}: {
  value: string
  types: IssueType[]
  onChange: (id: string) => void
  disabled?: boolean
}) {
  return (
    <TextField select label="Type" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} fullWidth>
      {types.map((t) => (
        <MenuItem key={t.id} value={t.id}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <TypeIcon type={t} />
            <span>{t.name}</span>
          </Stack>
        </MenuItem>
      ))}
    </TextField>
  )
}

/**
 * Find an issue by its key or by any part of its title (never its
 * description: only key and title show, so such a match would look wrong). `projectId` narrows the search; `filter`
 * drops what can't be picked (e.g. the issue itself, or the wrong level).
 */
export function IssuePicker({
  label,
  value,
  onChange,
  projectId,
  typeIds,
  exclude = [],
  autoFocus,
}: {
  label: string
  value: Issue | null
  onChange: (issue: Issue | null) => void
  projectId?: string
  typeIds?: string[]
  exclude?: string[]
  autoFocus?: boolean
}) {
  const { typeById } = useWorkspace()
  const [input, setInput] = useState('')
  const [options, setOptions] = useState<Issue[]>([])

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(async () => {
      let q = supabase.from('issues').select(ISSUE_COLUMNS)
      if (projectId) q = q.eq('project_id', projectId)
      if (typeIds) q = q.in('type_id', typeIds)
      const text = input.trim()
      const key = parseIssueKey(text)
      if (key) q = q.eq('key', `${key.projectKey}-${key.number}`)
      else for (const pattern of titlePatterns(text)) q = q.ilike('title', pattern)
      const { data } = await q.order('updated_at', { ascending: false }).limit(20)
      if (!cancelled) setOptions(((data ?? []) as unknown as Issue[]).filter((i) => !exclude.includes(i.id)))
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // exclude/typeIds are recreated by callers on each render; their contents are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, projectId, typeIds?.join(), exclude.join()])

  return (
    <Autocomplete
      value={value}
      options={value && !options.some((o) => o.id === value.id) ? [value, ...options] : options}
      filterOptions={(x) => x}
      inputValue={input}
      onInputChange={(_, v) => setInput(v)}
      getOptionLabel={(i) => `${i.key} ${i.title}`}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      onChange={(_, i) => onChange(i)}
      noOptionsText={input ? 'No matching issues' : 'Type a key or words'}
      renderOption={({ key, ...props }, i) => (
        <Box component="li" key={key} {...props} sx={{ gap: 1 }}>
          <TypeIcon type={typeById(i.type_id)} />
          <Typography variant="body2" sx={{ color: 'text.secondary', flexShrink: 0 }}>{i.key}</Typography>
          <Typography variant="body2" noWrap sx={{ minWidth: 0 }}>{i.title}</Typography>
          <FlagMark issue={i} size={16} />
        </Box>
      )}
      renderInput={(params) => <TextField {...params} label={label} autoFocus={autoFocus} />}
    />
  )
}
