// What a filter chip opens: a list to tick (with a search once it's long), a
// date (presets or a range), a number range, words, labels, or parent issues.
// Each edits the filter's values as a list of strings (lib/filters), applied
// as they change; typing waits for a pause.
import { useState, type ReactNode } from 'react'
import { Box, Checkbox, Chip, FormControlLabel, ListItemIcon, ListItemText, ListSubheader, MenuItem, MenuList, Radio, Stack, TextField } from '@mui/material'
import { NONE, numberBounds, rangeEnds, rangeSpec, type DateChoice } from '../../lib/filters'
import type { IssueName } from '../../lib/issueList'
import { IssuePicker, LabelsInput } from '../pickers'
import { useDraft } from './useDraft'

export interface Option {
  value: string
  label: string
  icon?: ReactNode
  // Drawn in place of the label (a status's lozenge); the search still reads the label.
  display?: ReactNode
  // A heading the option goes under.
  group?: string
  // What ticking it stands for, when more than its value (a status several projects have).
  ids?: string[]
}

export type Change = (next: (current: string[]) => string[]) => void

// A range's two ends: side by side, or one above the other where it's narrow.
const RANGE = { px: 2, pb: 1.5, pt: 1, flexWrap: 'wrap', '& > *': { flex: '1 1 125px' } } as const

// A long list says so, rather than drawing hundreds of rows.
const SHOWN = 150

export function OptionList({ label, options, value, onChange, mark = 'check' }: {
  label: string
  options: Option[]
  value: string[]
  onChange: Change
  // Several at once (ticks), one at a time (radios), or a plain menu.
  mark?: 'check' | 'radio' | 'none'
}) {
  const [q, setQ] = useState('')
  const words = q.trim().toLowerCase()
  const found = words ? options.filter((o) => `${o.label} ${o.group ?? ''}`.toLowerCase().includes(words)) : options
  const searchable = options.length > 8
  const idsOf = (o: Option) => o.ids ?? [o.value]
  const rows: ReactNode[] = []
  let heading: string | undefined
  for (const o of found.slice(0, SHOWN)) {
    if (o.group !== heading) {
      heading = o.group
      if (heading) rows.push(<ListSubheader key={`h:${heading}`} role="presentation" sx={{ lineHeight: '30px', bgcolor: 'transparent', position: 'static' }}>{heading}</ListSubheader>)
    }
    const on = idsOf(o).some((id) => value.includes(id))
    rows.push(
      <MenuItem key={o.value} role="option" aria-selected={on} dense
        onClick={() => onChange((now) => {
          const rest = now.filter((v) => !idsOf(o).includes(v))
          return on ? rest : mark !== 'check' ? idsOf(o) : [...rest, ...idsOf(o)]
        })}>
        {mark === 'radio' && <Radio size="small" checked={on} tabIndex={-1} sx={{ p: 0.5, mr: 1 }} />}
        {mark === 'check' && <Checkbox size="small" checked={on} tabIndex={-1} sx={{ p: 0.5, mr: 1 }} />}
        {o.icon && <ListItemIcon sx={{ minWidth: 30 }}>{o.icon}</ListItemIcon>}
        <ListItemText primary={o.display ?? o.label} slotProps={{ primary: { noWrap: true } }} />
      </MenuItem>,
    )
  }
  return (
    <Box>
      {searchable && (
        <Box sx={{ p: 1, pb: 0 }}>
          <TextField fullWidth size="small" autoFocus placeholder={`Find ${label.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)}
            slotProps={{ htmlInput: { 'aria-label': `Find ${label.toLowerCase()}` } }} />
        </Box>
      )}
      <MenuList role="listbox" aria-label={label} aria-multiselectable={mark === 'check'} autoFocusItem={!searchable} sx={{ maxHeight: 340, overflowY: 'auto' }}>
        {rows}
        {!found.length && <MenuItem disabled dense>{options.length ? 'Nothing matches' : 'Nothing to choose from'}</MenuItem>}
        {found.length > SHOWN && <MenuItem disabled dense>{found.length - SHOWN} more: type to find them</MenuItem>}
      </MenuList>
    </Box>
  )
}

export function DateEditor({ label, choices, value, onChange }: { label: string; choices: DateChoice[]; value: string[]; onChange: Change }) {
  const [from, to] = rangeEnds(value[0] ?? '')
  const set = (f: string, t: string) => onChange(() => [rangeSpec(f, t)].filter(Boolean))
  return (
    <Box>
      <OptionList label={label} options={choices} value={value} onChange={onChange} mark="radio" />
      <Stack direction="row" useFlexGap spacing={1} sx={RANGE}>
        <TextField size="small" type="date" label="From" value={from} onChange={(e) => set(e.target.value, to)} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField size="small" type="date" label="To" value={to} onChange={(e) => set(from, e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
      </Stack>
    </Box>
  )
}

export function NumberEditor({ empty, none = NONE, value, onChange }: { empty: string; none?: string; value: string[]; onChange: Change }) {
  const spec = value[0] ?? ''
  const isNone = spec === none
  const [draft, setDraft] = useDraft(isNone ? '' : spec, (v) => onChange(() => (numberBounds(v) ? [v] : [])), true)
  const [min, max] = rangeEnds(draft)
  return (
    <Box sx={{ p: 2 }}>
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', '& > *': { flex: '1 1 110px' } }}>
        <TextField size="small" type="number" label="At least" value={min} disabled={isNone} autoFocus onChange={(e) => setDraft(rangeSpec(e.target.value, max))} />
        <TextField size="small" type="number" label="At most" value={max} disabled={isNone} onChange={(e) => setDraft(rangeSpec(min, e.target.value))} />
      </Stack>
      <FormControlLabel label={empty} sx={{ mt: 1 }}
        control={<Checkbox size="small" checked={isNone} onChange={(e) => { setDraft(''); onChange(() => (e.target.checked ? [none] : [])) }} />} />
    </Box>
  )
}

/** An age in days: one of the usual ones, or a range. */
export function AgeEditor({ label, choices, value, onChange }: { label: string; choices: DateChoice[]; value: string[]; onChange: Change }) {
  const range = (spec: string) => (spec === NONE ? '' : spec)
  const [draft, setDraft] = useDraft(range(value[0] ?? ''), (v) => onChange(() => (numberBounds(v) ? [v] : [])), true)
  const [min, max] = rangeEnds(draft)
  return (
    <Box>
      <OptionList label={label} options={choices} value={value} mark="radio"
        onChange={(next) => {
          const chosen = next(value)
          setDraft(range(chosen[0] ?? ''))
          onChange(() => chosen)
        }} />
      <Stack direction="row" useFlexGap spacing={1} sx={RANGE}>
        <TextField size="small" type="number" label="At least (days)" value={min} onChange={(e) => setDraft(rangeSpec(e.target.value, max))}
          slotProps={{ htmlInput: { min: 0 } }} />
        <TextField size="small" type="number" label="At most (days)" value={max} onChange={(e) => setDraft(rangeSpec(min, e.target.value))}
          slotProps={{ htmlInput: { min: 0 } }} />
      </Stack>
    </Box>
  )
}

export function TextEditor({ label, empty, none, value, onChange }: { label: string; empty: string; none: string; value: string[]; onChange: Change }) {
  const isNone = value[0] === none
  const [draft, setDraft] = useDraft(isNone ? '' : value[0] ?? '', (v) => onChange(() => (v.trim() ? [v] : [])), true)
  return (
    <Box sx={{ p: 2 }}>
      <TextField size="small" fullWidth autoFocus label={`${label} contains`} value={draft} disabled={isNone} onChange={(e) => setDraft(e.target.value)} />
      <FormControlLabel label={empty} sx={{ mt: 1 }}
        control={<Checkbox size="small" checked={isNone} onChange={(e) => { setDraft(''); onChange(() => (e.target.checked ? [none] : [])) }} />} />
    </Box>
  )
}

export function LabelsEditor({ suggestions, value, onChange }: { suggestions: string[]; value: string[]; onChange: Change }) {
  return (
    <Box sx={{ p: 2 }}>
      <LabelsInput label="Any of these labels" value={value} suggestions={suggestions} onChange={(labels) => onChange(() => [...new Set(labels)])} />
    </Box>
  )
}

export function ParentsEditor({ parents, value, onChange }: { parents: Map<string, IssueName>; value: string[]; onChange: Change }) {
  return (
    <Stack spacing={1.5} sx={{ p: 2 }}>
      <IssuePicker key={value.join()} label="Parent issue" value={null} exclude={value} autoFocus
        onChange={(i) => i && onChange((now) => [...new Set([...now, i.id])])} />
      {value.length > 0 && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
          {value.map((id) => (
            <Chip key={id} size="small" label={parents.get(id)?.key ?? '…'} title={parents.get(id)?.title}
              onDelete={() => onChange((now) => now.filter((x) => x !== id))} />
          ))}
        </Stack>
      )}
    </Stack>
  )
}
