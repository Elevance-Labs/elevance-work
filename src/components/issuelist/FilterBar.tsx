// The Issues page's filters, as Jira's: a chip for each of the usual fields,
// and one for any other in use; a chip opens its editor, its cross clears it.
// More offers every other field, custom ones included.
import { useMemo, useState, type ReactNode } from 'react'
import { Box, Button, Chip, Popover } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown'
import CancelIcon from '@mui/icons-material/Cancel'
import { useMe } from '../../auth/AuthProvider'
import { CATEGORY_LABELS, PLACE_LABELS, PRIORITIES, PRIORITY_LABELS } from '../../lib/constants'
import { cycleLabel } from '../../lib/cycles'
import { NONE, NO_VALUE, ageLabel, customKey, dateLabel, numberLabel, type DateChoice, type IssueFilter } from '../../lib/filters'
import { withProjects, type ListLookups } from '../../lib/issueList'
import { featureOn } from '../../lib/projectFeatures'
import type { Field, IssuePlace, ProjectFeature, StatusCategory } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { PersonAvatar } from '../common'
import { PriorityIcon, TypeIcon } from '../IssueBits'
import { AgeEditor, DateEditor, LabelsEditor, NumberEditor, OptionList, ParentsEditor, TextEditor, type Option } from './editors'

/** Changes the filter from however it stands by then (clicks can outrun the address). */
export type SetFilter = (next: (f: IssueFilter) => Partial<IssueFilter>) => void

interface FilterField {
  key: string
  label: string
  kind: 'options' | 'single' | 'date' | 'number' | 'age' | 'text' | 'labels' | 'parents'
  options?: Option[]
  dates?: DateChoice[]
  // "Nothing there", for a number or words.
  empty?: string
  none?: string
  // Custom fields are listed after the rest, under their project.
  group?: string
  get: (f: IssueFilter) => string[]
  set: (f: IssueFilter, v: string[]) => Partial<IssueFilter>
}

type ListKey = { [K in keyof IssueFilter]: IssueFilter[K] extends string[] ? K : never }[keyof IssueFilter]
type SpecKey = 'created' | 'updated' | 'resolved' | 'start' | 'due' | 'points' | 'age' | 'statusAge' | 'flagged'

const list = (key: ListKey) => ({
  key,
  get: (f: IssueFilter) => f[key] as string[],
  set: (_: IssueFilter, v: string[]) => ({ [key]: v }) as Partial<IssueFilter>,
})
const spec = (key: SpecKey) => ({
  key,
  get: (f: IssueFilter) => (f[key] ? [f[key]] : []),
  set: (_: IssueFilter, v: string[]) => ({ [key]: v[0] ?? '' }) as Partial<IssueFilter>,
})

const PRIMARY = ['projects', 'types', 'statuses', 'assignees', 'coassignees', 'priorities']

const PAST: DateChoice[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
]
const AHEAD: DateChoice[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'In the next 7 days' },
  { value: 'month', label: 'In the next 30 days' },
]

const AGES: DateChoice[] = ['3..', '7..', '14..', '30..'].map((value) => ({ value, label: ageLabel(value, '') }))
const NO_AGE = 'No age yet'

function customField(field: Field, group: string, people: Option[]): FilterField {
  const none: Option = { value: NO_VALUE, label: 'No value' }
  const base = {
    key: customKey(field.id),
    label: field.name,
    group,
    empty: 'No value',
    none: NO_VALUE,
    get: (f: IssueFilter) => f.custom[field.id] ?? [],
    set: (f: IssueFilter, v: string[]) => {
      const { [field.id]: _, ...rest } = f.custom
      return { custom: v.length ? { ...rest, [field.id]: v } : rest }
    },
  }
  switch (field.kind) {
    case 'select':
    case 'multi_select':
      return { ...base, kind: 'options', options: [...field.options.map((o) => ({ value: o, label: o })), none] }
    case 'user':
      return { ...base, kind: 'options', options: [...people, none] }
    case 'checkbox':
      return { ...base, kind: 'single', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] }
    case 'number':
      return { ...base, kind: 'number' }
    case 'date':
      return { ...base, kind: 'date', dates: [...PAST, ...AHEAD.slice(1), { value: NO_VALUE, label: 'No value' }] }
    default:
      return { ...base, kind: 'text' }
  }
}

export default function FilterBar({ filter, setFilter, look, ready, labels, children }: {
  filter: IssueFilter
  setFilter: SetFilter
  look: ListLookups
  // Whether custom fields and the rest have been read.
  ready: boolean
  // Labels to suggest.
  labels: string[]
  // What follows the chips (Clear).
  children?: ReactNode
}) {
  const me = useMe()
  const { projects, issueTypes, statuses, profiles } = useWorkspace()
  const [open, setOpen] = useState<{ key: string; anchor: HTMLElement } | null>(null)

  const fields = useMemo<FilterField[]>(() => {
    const scope = projects.filter((p) => !filter.projects.length || filter.projects.includes(p.id))
    const inScope = (projectId: string) => scope.some((p) => p.id === projectId)
    const several = scope.length > 1
    const projectName = (id: string) => look.projectById(id)?.name ?? ''
    // One project's own things, under its name when there are several.
    const grouped = <T extends { project_id: string }>(rows: T[], option: (r: T) => Option): Option[] =>
      rows.filter((r) => inScope(r.project_id))
        .map((r) => ({ ...option(r), ...(several && { group: projectName(r.project_id) }) }))
        .sort((a, b) => (several ? a.group!.localeCompare(b.group!) : 0))

    // Statuses of the same name are one choice, whichever project has them.
    const byName = new Map<string, Option & { ids: string[]; at: number }>()
    for (const s of statuses.filter((x) => inScope(x.project_id))) {
      const key = s.name.toLowerCase()
      const at = ['todo', 'in_progress', 'done'].indexOf(s.category) * 1000 + s.position
      const seen = byName.get(key)
      if (seen) seen.ids.push(s.id)
      else byName.set(key, { value: s.id, label: s.name, ids: [s.id], at })
    }
    const people: Option[] = [
      { value: 'me', label: 'Me', icon: <PersonAvatar person={me} size={20} /> },
      ...profiles.filter((p) => p.active && p.id !== me.id).map((p) => ({ value: p.id, label: p.full_name, icon: <PersonAvatar person={p} size={20} /> })),
    ]
    const nobody = (label: string): Option => ({ value: NONE, label, icon: <PersonAvatar person={null} size={20} none={label} /> })
    // A feature every project here has off isn't offered (one in use still is, to clear it).
    const offered = (feature: ProjectFeature, used: boolean) => used || scope.some((p) => featureOn(p, feature))
    const place = (p: string): Option => ({ value: p, label: p === 'cycle' ? 'Any cycle' : PLACE_LABELS[p as IssuePlace] })
    // An older link may have a cycle among its places.
    const oldPlaces = filter.places.filter((p) => !(p in PLACE_LABELS))
      .map((p) => ({ value: p, label: p === 'current' ? 'Current cycle' : look.cycles.get(p)?.name ?? 'A cycle' }))

    return [
      { ...list('projects'), label: 'Project', kind: 'options', options: projects.map((p) => ({ value: p.id, label: p.name })),
        set: (f, v) => withProjects(f, v, look, statuses) },
      { ...list('types'), label: 'Type', kind: 'options', options: issueTypes.map((t) => ({ value: t.id, label: t.name, icon: <TypeIcon type={t} tooltip={false} /> })) },
      { ...list('statuses'), label: 'Status', kind: 'options', options: [...byName.values()].sort((a, b) => a.at - b.at) },
      { ...list('assignees'), label: 'Owner', kind: 'options', options: [people[0], nobody('No owner'), ...people.slice(1)] },
      { ...list('coassignees'), label: 'Assignees', kind: 'options', options: [people[0], nobody('No assignees'), ...people.slice(1)] },
      { ...list('priorities'), label: 'Priority', kind: 'options', options: PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p], icon: <PriorityIcon priority={p} /> })) },
      { ...list('involved'), label: 'Owner or assignee', kind: 'options', options: people },
      { ...list('categories'), label: 'Status category', kind: 'options', options: (['todo', 'in_progress', 'done'] as StatusCategory[]).map((c) => ({ value: c, label: CATEGORY_LABELS[c] })) },
      ...(offered('cycles', filter.cycles.length > 0) ? [{ ...list('cycles'), label: 'Cycle', kind: 'options' as const, options: [
        { value: 'current', label: 'Current cycle' },
        { value: 'upcoming', label: 'Upcoming cycle' },
        { value: NONE, label: 'Not in a cycle' },
        ...grouped([...look.cycles.values()], (c) => ({ value: c.id, label: cycleLabel(c), group: 'Cycles' })),
      ] }] : []),
      ...(offered('releases', filter.releases.length > 0) ? [{ ...list('releases'), label: 'Release', kind: 'options' as const, options: [
        { value: NONE, label: 'No release' }, ...grouped([...look.releases.values()], (r) => ({ value: r.id, label: r.name })),
      ] }] : []),
      { ...list('epics'), label: 'Epic', kind: 'options', options: [
        { value: NONE, label: 'No epic' }, ...grouped([...look.epics.values()], (e) => ({ value: e.id, label: `${e.key} ${e.title}` })),
      ] },
      { ...list('parents'), label: 'Parent', kind: 'parents' },
      { ...list('places'), label: 'Place', kind: 'options', options: [...['triage', 'worklog', 'board', 'cycle'].map(place), ...oldPlaces] },
      { ...list('labels'), label: 'Labels', kind: 'labels' },
      { ...spec('points'), label: 'Effort', kind: 'number', empty: 'No estimate' },
      { ...list('reporters'), label: 'Reporter', kind: 'options', options: people },
      { ...list('creators'), label: 'Created by', kind: 'options', options: people },
      { ...spec('due'), label: 'Due date', kind: 'date', dates: [{ value: 'overdue', label: 'Overdue' }, ...AHEAD, { value: NONE, label: 'No due date' }] },
      { ...spec('start'), label: 'Start date', kind: 'date', dates: [...PAST, ...AHEAD.slice(1), { value: NONE, label: 'No start date' }] },
      { ...spec('created'), label: 'Created', kind: 'date', dates: PAST },
      { ...spec('updated'), label: 'Updated', kind: 'date', dates: PAST },
      { ...spec('resolved'), label: 'Resolved', kind: 'date', dates: PAST },
      { ...spec('statusAge'), label: 'Age in status', kind: 'age', dates: AGES },
      { ...spec('age'), label: 'Age', kind: 'age', dates: [...AGES, { value: NONE, label: NO_AGE }] },
      { key: 'resolution', label: 'Resolution', kind: 'single', options: [{ value: 'unresolved', label: 'Unresolved' }, { value: 'resolved', label: 'Resolved' }],
        get: (f) => (f.resolution === 'any' ? [] : [f.resolution]), set: (_, v) => ({ resolution: (v[0] ?? 'any') as IssueFilter['resolution'] }) },
      { ...spec('flagged'), label: 'Flagged', kind: 'single', options: [{ value: 'yes', label: 'Flagged' }, { value: 'no', label: 'Not flagged' }] },
      ...[...look.fields.values()].filter((f) => inScope(f.project_id) || filter.custom[f.id])
        .map((f) => customField(f, several ? projectName(f.project_id) : 'Custom fields', people))
        .sort((a, b) => a.group!.localeCompare(b.group!)),
      // A custom field deleted since: only to clear.
      ...(ready ? Object.keys(filter.custom).filter((id) => !look.fields.has(id)).map((id): FilterField => ({
        key: customKey(id), label: 'Deleted field', kind: 'options', options: [], get: () => ['deleted'],
        set: (f) => ({ custom: Object.fromEntries(Object.entries(f.custom).filter(([k]) => k !== id)) }),
      })) : []),
    ]
  }, [filter.projects, filter.places, filter.cycles.length, filter.releases.length, filter.custom, projects, issueTypes, statuses, profiles, me, look, ready])

  const summary = (d: FilterField) => {
    const v = d.get(filter)
    if (d.kind === 'date' && v[0] !== d.none) return dateLabel(v[0], d.dates!)
    if (d.kind === 'number') return v[0] === d.none ? d.empty! : numberLabel(v[0], d.empty!)
    if (d.kind === 'age') return ageLabel(v[0], NO_AGE)
    if (d.kind === 'text') return v[0] === d.none ? d.empty! : v[0]
    if (d.kind === 'labels') return v.length === 1 ? v[0] : String(v.length)
    if (d.kind === 'parents') return v.length === 1 ? look.parents.get(v[0])?.key ?? '1' : String(v.length)
    const options: Option[] = d.options ?? d.dates ?? []
    const chosen = options.filter((o) => (o.ids ?? [o.value]).some((id) => v.includes(id)))
    return chosen.length === 1 ? chosen[0].label : String(chosen.length || v.length)
  }

  const chip = (d: FilterField) => {
    const on = d.get(filter).length > 0
    const show = (e: { currentTarget: HTMLElement }) => setOpen({ key: d.key, anchor: e.currentTarget.closest<HTMLElement>('.MuiChip-root') ?? e.currentTarget })
    return (
      <Chip key={d.key} label={on ? `${d.label}: ${summary(d)}` : d.label} variant={on ? 'filled' : 'outlined'} color={on ? 'primary' : 'default'}
        aria-haspopup="dialog" onClick={show}
        onDelete={on ? () => setFilter((f) => d.set(f, [])) : show}
        deleteIcon={on ? <CancelIcon /> : <ArrowDropDownIcon />}
        sx={{ height: 34, borderRadius: 1.5, maxWidth: 280, ...(!on && { bgcolor: 'background.paper' }) }} />
    )
  }

  const shown = fields.filter((d) => PRIMARY.includes(d.key) || d.get(filter).length > 0)
  const editing = fields.find((d) => d.key === open?.key)

  const editor = (d: FilterField) => {
    const value = d.get(filter)
    const change = (next: (v: string[]) => string[]) => setFilter((f) => d.set(f, next(d.get(f))))
    const props = { label: d.label, value, onChange: change }
    switch (d.kind) {
      case 'options': return <OptionList {...props} options={d.options!} />
      case 'single': return <OptionList {...props} options={d.options!} mark="radio" />
      case 'date': return <DateEditor {...props} choices={d.dates!} />
      case 'age': return <AgeEditor {...props} choices={d.dates!} />
      case 'number': return <NumberEditor {...props} empty={d.empty!} none={d.none} />
      case 'text': return <TextEditor {...props} empty={d.empty!} none={d.none!} />
      case 'labels': return <LabelsEditor {...props} suggestions={labels} />
      case 'parents': return <ParentsEditor {...props} parents={look.parents} />
    }
  }

  return (
    <>
      {shown.map(chip)}
      <Button size="small" color="inherit" startIcon={<AddIcon />} aria-haspopup="dialog" onClick={(e) => setOpen({ key: 'more', anchor: e.currentTarget })} sx={{ height: 34 }}>
        More
      </Button>
      {children}
      <Popover open={!!open} anchorEl={open?.anchor} onClose={() => setOpen(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': editing ? `Filter by ${editing.label}` : 'More filters', sx: { mt: 0.5, width: 320, maxWidth: '92vw' } } }}>
        {editing ? <Box key={editing.key}>{editor(editing)}</Box> : open?.key === 'more' && (
          <OptionList label="Fields" mark="none" value={[]}
            options={fields.filter((d) => !shown.includes(d)).map((d) => ({ value: d.key, label: d.label, group: d.group }))}
            onChange={(next) => setOpen({ key: next([])[0], anchor: open.anchor })} />
        )}
      </Popover>
    </>
  )
}
