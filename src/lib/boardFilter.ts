// What narrows the Board, a cycle and the worklog: the Filter button's fields
// (the usual ones, and those a person may add, the project's custom ones
// among them), what each reads from an issue, and whether an issue passes.
// Any of a field's values will do; every field in use must agree. Another
// field is an entry here and, when it is picked from a list, its options in
// components/board/BoardFilter. Also those pages' address: that filter, the
// quick ones and the grouping, so a link opens the same thing.
import type { Field, Issue } from './types'
import { isoDate, todayIso } from './constants'
import { isEmptyValue } from './fields'
import { NO_VALUE, customId, customKey, dateBounds, joinList, numberBounds, splitList } from './filters'
import { issueAge, peopleOn, statusAge, waitsIn } from './issues'

/** The values asked for per field, by its key; a field with none isn't there, or is empty. */
export type BoardFilter = Record<string, string[] | undefined>

/** An issue by its id, among those the page knows (its issues and their parents). */
export type FindIssue = (id: string) => Issue | undefined

export interface BoardFilterField {
  key: string
  label: string
  // Values ticked in a list, or one: a date or its range, a number's range, days, words to contain.
  kind: 'options' | 'date' | 'number' | 'age' | 'text'
  // What NO_VALUE is called, for a field that can be empty.
  none?: string
  values: (i: Issue, find: FindIssue, today: string) => string[]
  // The project's own field it stands for.
  custom?: Field
}

const maybe = (v: string | number | null) => (v === null ? [] : [String(v)])
const day = (instant: string) => [isoDate(new Date(instant))]

/** Always there. */
export const BOARD_FILTER_FIELDS: BoardFilterField[] = [
  {
    key: 'parent',
    label: 'Parent',
    kind: 'options',
    none: 'No parent',
    // A sub-task is under its parent's epic too (when the board knows it), as in the epic lanes.
    values: (i, find) => {
      if (!i.parent_id) return []
      const above = find(i.parent_id)?.parent_id
      return above && find(above) ? [i.parent_id, above] : [i.parent_id]
    },
  },
  { key: 'owner', label: 'Owner', kind: 'options', none: 'No owner', values: (i) => maybe(i.assignee_id) },
  { key: 'assignee', label: 'Assignee', kind: 'options', none: 'No assignees', values: (i) => i.coassignee_ids },
  // Open work in Triage or the Worklog has none (its status_id is only where it will start).
  { key: 'status', label: 'Status', kind: 'options', none: 'No status', values: (i) => (waitsIn(i.place) && !i.resolved_at ? [] : [i.status_id]) },
  { key: 'type', label: 'Type', kind: 'options', values: (i) => [i.type_id] },
  { key: 'labels', label: 'Labels', kind: 'options', none: 'No labels', values: (i) => i.labels },
]

// Added by whoever wants them.
const MORE_FIELDS: BoardFilterField[] = [
  { key: 'priority', label: 'Priority', kind: 'options', values: (i) => [i.priority] },
  { key: 'reporter', label: 'Reporter', kind: 'options', none: 'No reporter', values: (i) => maybe(i.reporter_id) },
  { key: 'release', label: 'Release', kind: 'options', none: 'No release', values: (i) => maybe(i.release_id) },
  { key: 'effort', label: 'Effort', kind: 'number', none: 'No estimate', values: (i) => maybe(i.story_points) },
  { key: 'due', label: 'Due date', kind: 'date', none: 'No due date', values: (i) => maybe(i.due_date) },
  { key: 'start', label: 'Start date', kind: 'date', none: 'No start date', values: (i) => maybe(i.start_date) },
  { key: 'statusAge', label: 'Age in status', kind: 'age', values: (i, _, today) => maybe(statusAge(i, today)) },
  { key: 'age', label: 'Age', kind: 'age', values: (i, _, today) => maybe(issueAge(i, today)) },
  { key: 'created', label: 'Created', kind: 'date', values: (i) => day(i.created_at) },
  { key: 'updated', label: 'Updated', kind: 'date', values: (i) => day(i.updated_at) },
  // Stamped by the database when it's done, cleared when reopened: open work has none.
  { key: 'resolved', label: 'Resolved', kind: 'date', values: (i) => (i.resolved_at ? day(i.resolved_at) : []) },
]

function customField(field: Field): BoardFilterField {
  const kinds: Partial<Record<Field['kind'], BoardFilterField['kind']>> = { number: 'number', date: 'date', text: 'text', url: 'text' }
  const base = { key: customKey(field.id), label: field.name, kind: kinds[field.kind] ?? 'options', custom: field }
  // Unticked is the same as never ticked.
  if (field.kind === 'checkbox') return { ...base, values: (i) => [i.custom[field.id] === true ? 'yes' : 'no'] }
  return {
    ...base,
    none: 'No value',
    values: (i) => {
      const v = i.custom[field.id]
      return isEmptyValue(v) ? [] : Array.isArray(v) ? v : [String(v)]
    },
  }
}

/** The fields a person may add to the usual ones: the rest of an issue's, then the project's own. */
export const moreFilterFields = (custom: Field[]) => [...MORE_FIELDS, ...custom.map(customField)]

/** How many fields are in use. */
export const boardFilterCount = (f: BoardFilter) => Object.values(f).filter((v) => v?.length).length

/** Whether what an issue has in a field (`has`) is what's asked for. A range that says nothing asks for nothing. */
function passes(field: BoardFilterField, i: Issue, has: string[], wanted: string[], today: string) {
  if (field.kind === 'options') return has.length ? has.some((v) => wanted.includes(v)) : wanted.includes(NO_VALUE)
  const asked = wanted[0]
  if (asked === NO_VALUE) return !has.length
  if (field.kind === 'text') return !!has.length && has[0].toLowerCase().includes(asked.trim().toLowerCase())
  if (field.kind === 'date') {
    const b = dateBounds(asked, today)
    if (!b) return true
    // Late means still open.
    if (asked === 'overdue' && i.resolved_at) return false
    return !!has.length && (!b.from || has[0] >= b.from) && (!b.to || has[0] <= b.to)
  }
  const b = numberBounds(asked)
  if (!b) return true
  return !!has.length && (b.min === undefined || Number(has[0]) >= b.min) && (b.max === undefined || Number(has[0]) <= b.max)
}

/**
 * The values a field picked from a list offers: what the issues have, "none"
 * when some have nothing there, and whatever is ticked (its last issue may
 * have left since).
 */
export function boardFilterValues(field: BoardFilterField, issues: Issue[], ticked: string[], find: FindIssue, today = todayIso()): string[] {
  const found = new Set(ticked)
  for (const i of issues) {
    const has = field.values(i, find, today)
    for (const v of has) found.add(v)
    if (!has.length) found.add(NO_VALUE)
  }
  return [...found]
}

/** 'none': one set of columns on the board; groups by status in a list. */
export type BoardGroup = 'none' | 'owner' | 'epic'

/** What narrows and groups a board (the worklog has no grouping), as its address says it. */
export interface BoardView {
  text: string
  people: string[] // owners or assignees, 'none' for no owner
  flagged: boolean
  group: BoardGroup
  subtasks: boolean // every card's opened
  fields: BoardFilter
}

/** Whether anything is narrowing it. */
export const isNarrowed = (v: BoardView) => !!v.text.trim() || v.people.length > 0 || v.flagged || boardFilterCount(v.fields) > 0

/** What tells whether an issue passes everything that narrows the view (`custom`: the project's own fields). */
export function viewMatcher(v: BoardView, find: FindIssue, custom: Field[], today = todayIso()) {
  const t = v.text.trim().toLowerCase()
  // A field that isn't there (deleted since the link was made) asks for nothing.
  const inUse = [...BOARD_FILTER_FIELDS, ...moreFilterFields(custom)].flatMap((field) => {
    const wanted = v.fields[field.key]
    return wanted?.length ? [{ field, wanted }] : []
  })
  return (i: Issue) =>
    (!t || i.key.toLowerCase().includes(t) || i.title.toLowerCase().includes(t)) &&
    (!v.people.length || peopleOn(i).some((id) => v.people.includes(id))) &&
    (!v.flagged || !!i.flag_reason) &&
    inUse.every(({ field, wanted }) => passes(field, i, field.values(i, find, today), wanted, today))
}

// The Filter button's part of an address: its known fields, and any custom one.
const FIELD_KEYS = [...BOARD_FILTER_FIELDS, ...MORE_FIELDS].map((d) => d.key)
const fieldKeysIn = (params: URLSearchParams) => [...FIELD_KEYS, ...[...params.keys()].filter((k) => customId(k))]

export function boardViewFromParams(params: URLSearchParams): BoardView {
  const group = params.get('group')
  const fields: BoardFilter = {}
  for (const key of fieldKeysIn(params)) {
    const values = splitList(params.get(key) ?? '')
    if (values.length) fields[key] = values
  }
  return {
    text: params.get('q') ?? '',
    people: splitList(params.get('people') ?? ''),
    flagged: params.get('flagged') === 'yes',
    group: group === 'owner' || group === 'epic' ? group : 'none',
    subtasks: params.get('subtasks') === 'yes',
    fields,
  }
}

/** The address for a view: only what's in use, the rest of `base` (the cycle, an open issue) kept. */
export function boardViewToParams(view: BoardView, base = new URLSearchParams()) {
  const next = new URLSearchParams(base)
  const set = (key: string, value: string) => (value ? next.set(key, value) : next.delete(key))
  set('q', view.text)
  set('people', joinList(view.people))
  set('flagged', view.flagged ? 'yes' : '')
  set('group', view.group === 'none' ? '' : view.group)
  set('subtasks', view.subtasks ? 'yes' : '')
  for (const key of fieldKeysIn(base)) next.delete(key)
  for (const [key, values] of Object.entries(view.fields)) set(key, joinList(values ?? []))
  return next
}

// ---------------------------------------------------------------------------
// Saved filters: the Filter button's fields and nothing else. The search, the
// avatars, Flagged and the grouping are each person's own, on top of one.
// ---------------------------------------------------------------------------

/** A saved filter's `query`: its fields, as the address says them. */
export const fieldsToQuery = (fields: BoardFilter): Record<string, string> =>
  Object.fromEntries(Object.entries(fields).flatMap(([k, v]) => (v?.length ? [[k, joinList(v)]] : [])))

export function fieldsFromQuery(query: Record<string, unknown>): BoardFilter {
  const known = Object.entries(query).filter((e): e is [string, string] => typeof e[1] === 'string')
  return boardViewFromParams(new URLSearchParams(known)).fields
}

/** Whether two ask for the same, in whatever order their values were ticked. */
export function sameFields(a: BoardFilter, b: BoardFilter) {
  const form = (f: BoardFilter) => JSON.stringify(Object.entries(f)
    .flatMap(([k, v]) => (v?.length ? [[k, [...v].sort()] as const] : [])).sort(([x], [y]) => (x < y ? -1 : 1)))
  return form(a) === form(b)
}
