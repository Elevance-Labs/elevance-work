// The Filter button beside the avatars on a board and the worklog, as Jira's:
// it opens the fields on the left and the chosen one's options on the right,
// applied as they are ticked, and says how many fields are in use. Add field
// offers the rest of an issue's fields and the project's own: which ones were
// added is remembered in this browser, what they're filtered to is not (that
// is in the address). The fields and their rules are in lib/boardFilter.
import { useEffect, useRef, useState } from 'react'
import { Box, Button, IconButton, ListItemButton, ListItemText, Popover, Stack, Tooltip, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import CloseIcon from '@mui/icons-material/Close'
import FilterListIcon from '@mui/icons-material/FilterList'
import { useMe } from '../../auth/AuthProvider'
import { BOARD_FILTER_FIELDS, boardFilterValues, moreFilterFields, type BoardFilter as Filter, type BoardFilterField, type FindIssue } from '../../lib/boardFilter'
import { PRIORITIES, PRIORITY_LABELS } from '../../lib/constants'
import { AGE_CHOICES, COMING_DATES, NO_VALUE, PAST_DATES, type DateChoice } from '../../lib/filters'
import { featureOn } from '../../lib/projectFeatures'
import type { Issue, ProjectStatus } from '../../lib/types'
import { useProject } from '../../pages/project/projectContext'
import { useProjectMeta } from '../../workspace/useProjectMeta'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { PersonAvatar } from '../common'
import { PriorityIcon, StatusLozenge, TypeIcon } from '../IssueBits'
import { AgeEditor, DateEditor, NumberEditor, OptionList, TextEditor, type Option } from '../issuelist/editors'

// The fields added, by key, for every project (another's custom fields just aren't shown).
const ADDED_KEY = 'elevance.work.filter-fields'
function readAdded(): string[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(ADDED_KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}
function writeAdded(keys: string[]) {
  try {
    window.localStorage.setItem(ADDED_KEY, JSON.stringify(keys))
  } catch {
    // Storage can be refused (private windows); the choice then lasts the visit.
  }
}

/** The usual days for a date field, and none where it can be empty. */
function datesFor(d: BoardFilterField): DateChoice[] {
  const none = d.none ? [{ value: NO_VALUE, label: d.none }] : []
  if (d.key === 'due') return [{ value: 'overdue', label: 'Overdue' }, ...COMING_DATES, ...none]
  return d.none ? [...PAST_DATES, ...COMING_DATES.slice(1), ...none] : PAST_DATES
}

/** A count beside a label, in the button and by each field. */
function Count({ value, inverse }: { value: number; inverse?: boolean }) {
  return (
    <Box component="span" sx={{ minWidth: 18, height: 18, px: 0.5, borderRadius: 5, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 11, fontWeight: 600, lineHeight: 1, flexShrink: 0,
      ...(inverse ? { bgcolor: 'primary.contrastText', color: 'primary.main' } : { bgcolor: 'primary.main', color: 'primary.contrastText' }) }}>
      {value}
    </Box>
  )
}

export default function BoardFilter({ issues, shown, total = issues.length, statuses, find, value, onChange }: {
  // Everything on the page, and how much of it every filter leaves.
  issues: Issue[]
  shown: number
  // Of how many, when not every issue is listed on its own (sub-tasks within a card).
  total?: number
  // Those to offer; none where nothing has a status, so the field isn't there.
  statuses: ProjectStatus[]
  find: FindIssue
  value: Filter
  onChange: (next: (f: Filter) => Filter) => void
}) {
  const me = useMe()
  const { project } = useProject()
  const meta = useProjectMeta(project.id)
  const { profileById, typeById, issueTypes } = useWorkspace()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [picked, setPicked] = useState('parent')
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState(readAdded)
  const inUse = (d: BoardFilterField) => !!value[d.key]?.length
  const more = moreFilterFields(meta?.fields ?? []).filter((d) => d.key !== 'release' || featureOn(project, 'releases') || inUse(d))
  // Those added, in that order, then any a link filters by (still there when its last value is unticked).
  const extra = [
    ...added.flatMap((k) => more.find((d) => d.key === k) ?? []),
    ...more.filter((d) => (inUse(d) || d.key === picked) && !added.includes(d.key)),
  ]
  const fields = [...BOARD_FILTER_FIELDS.filter((d) => d.key !== 'status' || statuses.length > 0), ...extra]
  const toAdd = more.filter((d) => !extra.includes(d))
  const count = fields.filter(inUse).length
  const field = fields.find((d) => d.key === picked) ?? fields[0]
  const key = field.key
  const chosen = value[key] ?? []

  const show = (k: string) => {
    setPicked(k)
    setAdding(false)
  }
  const keep = (keys: string[]) => {
    setAdded(keys)
    writeAdded(keys)
  }
  const remove = (k: string) => {
    keep(added.filter((x) => x !== k))
    if (picked === k) setPicked('parent')
    if (value[k]?.length) onChange((f) => ({ ...f, [k]: [] }))
  }
  // A field just added may be below the ones in sight.
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!adding) row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [key, adding])

  const optionsFor = (): Option[] => {
    const values = boardFilterValues(field, issues, chosen, find)
    const ids = values.filter((v) => v !== NO_VALUE)
    const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label, undefined, { numeric: true })
    const person = (id: string): Option => {
      const p = profileById(id)
      return { value: id, label: `${p?.full_name ?? 'Someone'}${id === me.id ? ' (you)' : ''}`, icon: <PersonAvatar person={p} size={20} /> }
    }
    let options: Option[]
    if (key === 'status') {
      // Every status, in workflow order, whether or not anything is in it now.
      options = [...statuses].sort((a, b) => a.position - b.position)
        .map((s) => ({ value: s.id, label: s.name, display: <StatusLozenge status={s} /> }))
    } else if (key === 'parent') {
      const isEpic = (o: Option) => typeById(find(o.value)?.type_id)?.level === 'epic'
      options = ids.map((id) => {
        const p = find(id)
        return { value: id, label: p ? `${p.key} ${p.title}` : 'An issue you can’t see', icon: <TypeIcon type={typeById(p?.type_id)} tooltip={false} /> }
      }).sort((a, b) => Number(isEpic(b)) - Number(isEpic(a)) || byLabel(a, b))
    } else if (key === 'owner' || key === 'assignee' || key === 'reporter' || field.custom?.kind === 'user') {
      options = ids.map(person).sort((a, b) => Number(b.value === me.id) - Number(a.value === me.id) || byLabel(a, b))
    } else if (key === 'type') {
      options = issueTypes.filter((t) => ids.includes(t.id)).map((t) => ({ value: t.id, label: t.name, icon: <TypeIcon type={t} tooltip={false} /> }))
    } else if (key === 'priority') {
      options = PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p], icon: <PriorityIcon priority={p} /> }))
    } else if (key === 'release') {
      // By release date, as they're read.
      const releases = (meta?.releases ?? []).filter((r) => ids.includes(r.id))
      options = releases.map((r) => ({ value: r.id, label: r.name }))
    } else if (field.custom?.kind === 'checkbox') {
      options = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]
    } else if (field.custom) {
      // Its choices in their order, then any an issue has that is no longer one.
      options = [...new Set([...field.custom.options, ...ids])].map((o) => ({ value: o, label: o }))
    } else {
      options = ids.map((l) => ({ value: l, label: l })).sort(byLabel)
    }
    // "None" is only a choice beside something else, or to untick it.
    const none = field.none && values.includes(NO_VALUE) && (options.length > 0 || chosen.includes(NO_VALUE))
    return none ? [{ value: NO_VALUE, label: field.none! }, ...options] : options
  }

  const editor = () => {
    const props = { label: field.label, value: chosen, onChange: (next: (v: string[]) => string[]) => onChange((f) => ({ ...f, [key]: next(f[key] ?? []) })) }
    const empty = { empty: field.none ?? '', none: NO_VALUE }
    switch (field.kind) {
      case 'options': return <OptionList key={key} {...props} options={optionsFor()} />
      case 'date': return <DateEditor key={key} {...props} choices={datesFor(field)} />
      case 'age': return <AgeEditor key={key} {...props} choices={AGE_CHOICES} />
      case 'number': return <NumberEditor key={key} {...props} {...empty} />
      case 'text': return <TextEditor key={key} {...props} {...empty} />
    }
  }
  const listing = adding || field.kind === 'options'

  return (
    <>
      <Button variant={count ? 'contained' : 'outlined'} color={count ? 'primary' : 'inherit'} startIcon={<FilterListIcon />}
        aria-label={count ? `Filter: ${count} field${count === 1 ? '' : 's'} in use` : 'Filter'} aria-haspopup="dialog" aria-expanded={!!anchor}
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ height: 36, gap: 0.75, '& .MuiButton-startIcon': { mr: 0 }, ...(!count && { borderColor: 'divider', bgcolor: 'background.paper' }) }}>
        Filter
        {count > 0 && <Count value={count} inverse />}
      </Button>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => { setAnchor(null); setAdding(false) }} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Filter', sx: { mt: 0.5, width: 520, maxWidth: '92vw' } } }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '124px minmax(0, 1fr)', sm: '168px minmax(0, 1fr)' }, gridTemplateRows: 'min(260px, 55vh) auto' }}>
          <Box sx={{ minHeight: 0, display: 'flex', flexDirection: 'column', borderRight: 1, borderColor: 'divider' }}>
            <Box role="group" aria-label="Fields" sx={{ flex: '1 1 0', minHeight: 0, py: 0.5, overflowY: 'auto' }}>
              {fields.map((d) => {
                const n = value[d.key]?.length ?? 0
                const on = !adding && d.key === key
                const own = extra.includes(d)
                return (
                  <Box key={d.key} ref={on ? row : undefined} sx={{ position: 'relative' }}>
                    <ListItemButton dense selected={on} aria-current={on} aria-label={n ? `${d.label}: ${n} chosen` : d.label}
                      onClick={() => show(d.key)} sx={{ gap: 1, ...(own && { pr: 4.5 }) }}>
                      <ListItemText primary={d.label} title={d.label} slotProps={{ primary: { noWrap: true, sx: { fontWeight: on ? 600 : 400 } } }} />
                      {n > 0 && <Count value={n} />}
                    </ListItemButton>
                    {own && (
                      <Tooltip title="Remove field">
                        <IconButton size="small" aria-label={`Remove ${d.label}`} onClick={() => remove(d.key)}
                          sx={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', p: 0.25 }}>
                          <CloseIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Box>
                )
              })}
            </Box>
            {toAdd.length > 0 && (
              <Button size="small" color={adding ? 'primary' : 'inherit'} startIcon={<AddIcon />} aria-pressed={adding} onClick={() => setAdding(true)}
                sx={{ flexShrink: 0, justifyContent: 'flex-start', px: 2, borderRadius: 0 }}>
                Add field
              </Button>
            )}
          </Box>
          {/* A list scrolls under its search when there is one; the rest scroll whole. */}
          <Box sx={{ minHeight: 0, minWidth: 0, ...(listing ? { display: 'flex', '& > *': { flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' },
            '& [role="listbox"]': { maxHeight: 'none', flex: '1 1 0', minHeight: 0 } } : { overflowY: 'auto' }) }}>
            {adding ? (
              <OptionList label="Fields to add" mark="none" value={[]}
                options={toAdd.map((d) => ({ value: d.key, label: d.label, ...(d.custom && { group: 'Custom fields' }) }))}
                onChange={(next) => {
                  const [k] = next([])
                  keep([...added.filter((x) => x !== k), k])
                  show(k)
                }} />
            ) : editor()}
          </Box>
          <Box sx={{ p: 0.75, borderTop: 1, borderRight: 1, borderColor: 'divider' }}>
            <Button size="small" color="inherit" disabled={!count} onClick={() => onChange(() => ({}))}>Clear all</Button>
          </Box>
          <Stack direction="row" sx={{ p: 0.75, pr: 2, alignItems: 'center', justifyContent: 'space-between', borderTop: 1, borderColor: 'divider' }}>
            {adding ? <Button size="small" color="inherit" onClick={() => setAdding(false)}>Cancel</Button> : (
              <Button size="small" color="inherit" aria-label={`Clear ${field.label}`} disabled={!chosen.length}
                onClick={() => onChange((f) => ({ ...f, [key]: [] }))}>
                Clear
              </Button>
            )}
            <Typography variant="caption" role="status" sx={{ color: 'text.secondary' }}>{shown} of {total} issues</Typography>
          </Stack>
        </Box>
      </Popover>
    </>
  )
}
