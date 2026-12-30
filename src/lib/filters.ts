// The issue filter and how the list shows it: what the Issues page holds, how
// it travels in the URL and in a saved filter (filter, sort, grouping and
// columns alike), and how it becomes a query.
import { parseIssueKey } from './issues'
import { addDays, formatDate, todayIso } from './constants'
import type { Field, IssuePriority, ProjectStatus, StatusCategory } from './types'

const PLACES: string[] = ['triage', 'worklog', 'board', 'cycle']
const NO_ID = '00000000-0000-0000-0000-000000000000'
/** Nothing there: no owner, no epic, no date… */
export const NONE = 'none'
/** The same for a custom field, whose own options may well be called "none". */
export const NO_VALUE = '__none'
/** `columns` for just the key and summary (empty is the default set). */
export const NO_COLUMNS = 'none'
/** A custom field's key in the address, a saved filter, a grouping or a column. */
export const CUSTOM = 'cf.'
export const customKey = (fieldId: string) => `${CUSTOM}${fieldId}`
export const customId = (key: string) => (key.startsWith(CUSTOM) ? key.slice(CUSTOM.length) : null)

export type SortKey = 'updated' | 'created' | 'priority' | 'key' | 'due' | 'rank'

export interface IssueFilter {
  projects: string[]
  types: string[]
  statuses: string[]
  categories: StatusCategory[]
  // Profile ids, plus 'me' and 'none'. `assignees` is the owner (its key from
  // before issues had both, kept for saved filters and links), `coassignees`
  // the assignees, `involved` whoever is either.
  assignees: string[]
  coassignees: string[]
  involved: string[]
  reporters: string[]
  creators: string[]
  priorities: IssuePriority[]
  // Where issues sit: 'triage', 'worklog', 'board', 'cycle' (any cycle). An
  // older link may mix in 'current' and cycle ids; any of them.
  places: string[]
  // Cycle ids, plus 'current' and 'upcoming' (whichever they are that day) and 'none'.
  cycles: string[]
  // Release ids, plus 'none'.
  releases: string[]
  // Epic ids, plus 'none'; sub-tasks count under their parent's epic.
  epics: string[]
  parents: string[]
  labels: string[]
  text: string
  resolution: 'any' | 'unresolved' | 'resolved'
  // Dates: a preset or `from..to` (see dateBounds); '' any.
  created: string
  updated: string
  resolved: string
  start: string
  due: string
  // Effort: `min..max`, either end open, or 'none'.
  points: string
  // Days on the Board or in cycles, and in its status:
  // `min..max`; for the first also 'none' (not there yet). Open work only.
  age: string
  statusAge: string
  // Flagged ('yes') or not ('no'); '' either.
  flagged: '' | 'yes' | 'no'
  // Custom fields by id. Options, people and 'yes' / 'no' are lists; words, a
  // number (as points) and a date (as due) are lists of one. NO_VALUE: empty.
  custom: Record<string, string[]>
  // How the list shows it: order, grouping ('' none) and columns ([] the default).
  sort: SortKey
  group: string
  columns: string[]
}

export const EMPTY_FILTER: IssueFilter = {
  projects: [],
  types: [],
  statuses: [],
  categories: [],
  assignees: [],
  coassignees: [],
  involved: [],
  reporters: [],
  creators: [],
  priorities: [],
  places: [],
  cycles: [],
  releases: [],
  epics: [],
  parents: [],
  labels: [],
  text: '',
  resolution: 'any',
  created: '',
  updated: '',
  resolved: '',
  start: '',
  due: '',
  points: '',
  age: '',
  statusAge: '',
  flagged: '',
  custom: {},
  sort: 'updated',
  group: '',
  columns: [],
}

const LIST_KEYS = [
  'projects', 'types', 'statuses', 'categories', 'assignees', 'coassignees', 'involved', 'reporters', 'creators', 'priorities', 'places', 'cycles', 'releases',
  'epics', 'parents', 'labels', 'columns',
] as const
const TEXT_KEYS = [
  'text', 'resolution', 'created', 'updated', 'resolved', 'start', 'due', 'points', 'age', 'statusAge', 'flagged', 'sort', 'group',
] as const
/** What decides how the list looks, not which issues are in it. */
export const VIEW_KEYS: (keyof IssueFilter)[] = ['sort', 'group', 'columns']

export const SORT_LABELS: Record<SortKey, string> = {
  updated: 'Recently updated',
  created: 'Newest',
  priority: 'Priority',
  key: 'Key',
  due: 'Due date',
  rank: 'Rank',
}

/** Only what differs from the empty filter, so URLs and saved filters stay short. */
export function filterToQuery(filter: IssueFilter): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {}
  for (const k of LIST_KEYS) if (filter[k].length) out[k] = [...filter[k]]
  for (const k of TEXT_KEYS) if (filter[k] !== EMPTY_FILTER[k]) out[k] = filter[k]
  for (const id of Object.keys(filter.custom).sort()) if (filter.custom[id].length) out[customKey(id)] = [...filter.custom[id]]
  return out
}

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** Read a saved filter's query (or anything shaped like one) back, ignoring what doesn't fit. */
export function filterFromQuery(query: Record<string, unknown> | null | undefined): IssueFilter {
  const f: IssueFilter = { ...EMPTY_FILTER, custom: {} }
  if (!query) return f
  for (const k of LIST_KEYS) if (Array.isArray(query[k])) (f[k] as string[]) = strings(query[k])
  for (const k of TEXT_KEYS) {
    const v = query[k]
    if (typeof v === 'string') (f[k] as string) = v
  }
  for (const [k, v] of Object.entries(query)) {
    const id = customId(k)
    if (id && strings(v).length) f.custom[id] = strings(v)
  }
  if (!Object.hasOwn(SORT_LABELS, f.sort)) f.sort = EMPTY_FILTER.sort
  // Cycles were once chosen among the places.
  if (f.places.length && !f.places.some((p) => PLACES.includes(p))) {
    f.cycles = [...new Set([...f.cycles, ...f.places])]
    f.places = []
  }
  return f
}

// Lists are comma-separated in the address; an option's own commas are escaped.
export const joinList = (xs: string[]) => xs.map((x) => x.replace(/[\\,]/g, '\\$&')).join(',')
export const splitList = (s: string) =>
  (s.match(/(?:\\.|[^,\\])+/gs) ?? []).map((x) => x.replace(/\\(.)/gs, '$1'))

export function filterToSearch(filter: IssueFilter, base = new URLSearchParams()) {
  const params = new URLSearchParams(base)
  for (const k of [...params.keys()]) if (customId(k)) params.delete(k)
  for (const k of [...LIST_KEYS, ...TEXT_KEYS]) params.delete(k)
  for (const [k, v] of Object.entries(filterToQuery(filter))) params.set(k, Array.isArray(v) ? joinList(v) : v)
  return params
}

export function filterFromSearch(params: URLSearchParams): IssueFilter {
  const query: Record<string, unknown> = {}
  for (const [k, v] of params) {
    if (!v) continue
    if ((LIST_KEYS as readonly string[]).includes(k) || customId(k)) query[k] = splitList(v)
    else if ((TEXT_KEYS as readonly string[]).includes(k)) query[k] = v
  }
  return filterFromQuery(query)
}

/**
 * The filter part of an Issues page address, normalised: a saved filter's
 * query, or the current search string. Two that match are the same view.
 */
export function viewSearch(from: Record<string, unknown> | URLSearchParams): string {
  return filterToSearch(from instanceof URLSearchParams ? filterFromSearch(from) : filterFromQuery(from)).toString()
}

export function isEmptyFilter(filter: IssueFilter, ignore: (keyof IssueFilter)[] = VIEW_KEYS) {
  return Object.keys(filterToQuery(filter)).every((k) => ignore.includes(k as keyof IssueFilter))
}

export interface FilterContext {
  me: string
  statuses: ProjectStatus[]
  // Each project's current and upcoming cycle (for 'current' and 'upcoming').
  currentCycleIds: string[]
  upcomingCycleIds: string[]
  // Epics have no epic of their own, so "no epic" leaves them out.
  epicTypeIds: string[]
  // The custom fields the filter may name; one it doesn't find (deleted) is ignored.
  fields: Field[]
  today?: string
}

/** The status ids a filter allows, from its statuses and categories (null: any). */
function allowedStatuses(filter: IssueFilter, ctx: FilterContext) {
  if (!filter.statuses.length && !filter.categories.length) return null
  return ctx.statuses
    .filter((s) => (!filter.statuses.length || filter.statuses.includes(s.id)) &&
      (!filter.categories.length || filter.categories.includes(s.category)))
    .map((s) => s.id)
}

const asMe = (ids: string[], me: string) => [...new Set(ids.map((x) => (x === 'me' ? me : x)))]

export interface DateBounds {
  from?: string
  to?: string
  none?: boolean
}

const RANGE = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/

/** The days a date filter means (both included), as of today; null: any, or nothing it understands. */
export function dateBounds(spec: string, today: string): DateBounds | null {
  if (spec === NONE) return { none: true }
  if (spec === 'today') return { from: today, to: today }
  if (spec === 'overdue') return { to: addDays(today, -1) }
  if (spec === 'week') return { from: today, to: addDays(today, 7) }
  if (spec === 'month') return { from: today, to: addDays(today, 30) }
  const ago = /^(\d{1,3})d$/.exec(spec)
  if (ago) return { from: addDays(today, -Number(ago[1])), to: today }
  const range = RANGE.exec(spec)
  if (range && (range[1] || range[2])) return { ...(range[1] && { from: range[1] }), ...(range[2] && { to: range[2] }) }
  return null
}

/** A number filter's ends, or none; null: any. */
export function numberBounds(spec: string): { min?: number; max?: number; none?: boolean } | null {
  if (spec === NONE) return { none: true }
  const m = /^(-?\d+(?:\.\d+)?)?\.\.(-?\d+(?:\.\d+)?)?$/.exec(spec)
  if (!m || (!m[1] && !m[2])) return null
  return { ...(m[1] && { min: Number(m[1]) }), ...(m[2] && { max: Number(m[2]) }) }
}

/** `from..to` from two inputs, either blank; '' when both are. */
export const rangeSpec = (from: string, to: string) => (from || to ? `${from}..${to}` : '')

export interface DateChoice {
  value: string
  label: string
}

export const PAST_DATES: DateChoice[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
]
export const COMING_DATES: DateChoice[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'In the next 7 days' },
  { value: 'month', label: 'In the next 30 days' },
]
export const AGE_CHOICES: DateChoice[] = [3, 7, 14, 30].map((days) => ({ value: `${days}..`, label: `${days}+ days` }))

/** A `from..to`'s two ends, '' where open (or not a range). */
export const rangeEnds = (spec: string) => (spec.includes('..') ? spec.split('..') : ['', ''])

/** A date filter in words: a preset's name, or its range. */
export function dateLabel(spec: string, choices: DateChoice[]) {
  const [from, to] = rangeEnds(spec)
  if (from && to) return from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`
  if (from) return `from ${formatDate(from)}`
  if (to) return `until ${formatDate(to)}`
  return choices.find((c) => c.value === spec)?.label ?? spec
}

/** A number filter in words. */
export function numberLabel(spec: string, empty: string) {
  const b = numberBounds(spec)
  if (!b) return spec
  if (b.none) return empty
  if (b.min !== undefined && b.max !== undefined) return b.min === b.max ? String(b.min) : `${b.min} – ${b.max}`
  return b.min !== undefined ? `${b.min} or more` : `${b.max} or less`
}

/** An age filter in words, in days. */
export function ageLabel(spec: string, empty: string) {
  const b = numberBounds(spec)
  if (!b) return spec
  if (b.none) return empty
  if (b.max === undefined) return `${b.min}+ days`
  return b.min === undefined ? `Up to ${b.max} days` : b.min === b.max ? `${b.min} days` : `${b.min} – ${b.max} days`
}

// The part of a PostgREST query builder this uses (and the test mock provides).
export interface FilterableQuery<Q> {
  in(column: string, values: readonly unknown[]): Q
  eq(column: string, value: unknown): Q
  is(column: string, value: null): Q
  not(column: string, operator: string, value: unknown): Q
  gte(column: string, value: unknown): Q
  lte(column: string, value: unknown): Q
  lt(column: string, value: unknown): Q
  or(filters: string): Q
  overlaps(column: string, value: readonly unknown[]): Q
  textSearch(column: string, query: string, options?: { type?: 'websearch'; config?: string }): Q
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): Q
}

/** An issues query as the filter and the list page use it (PostgREST's own types are too deep to check against). */
export type IssueQuery = FilterableQuery<IssueQuery> & {
  limit(n: number): IssueQuery
  range(from: number, to: number): PromiseLike<{ data: unknown; error: { code?: string; message: string } | null; count: number | null }>
}

/** A column that may be one of these ids or, with 'none', empty. */
function idsOrNone<Q extends FilterableQuery<Q>>(q: Q, column: string, values: string[]): Q {
  const ids = values.filter((v) => v !== NONE)
  if (!values.includes(NONE)) return ids.length ? q.in(column, ids) : q
  return ids.length ? q.or(`${column}.is.null,${column}.in.(${ids.join(',')})`) : q.is(column, null)
}

/** A plain date column within a date filter. */
function dateWithin<Q extends FilterableQuery<Q>>(q: Q, column: string, spec: string, today: string): Q {
  const b = dateBounds(spec, today)
  if (!b) return q
  if (b.none) return q.is(column, null)
  let out = q
  if (b.from) out = out.gte(column, b.from)
  if (b.to) out = out.lte(column, b.to)
  return out
}

/** An instant within a date filter, by the viewer's own days. */
function instantWithin<Q extends FilterableQuery<Q>>(q: Q, column: string, spec: string, today: string): Q {
  const b = dateBounds(spec, today)
  if (!b) return q
  if (b.none) return q.is(column, null)
  const midnight = (day: string) => new Date(`${day}T00:00:00`).toISOString()
  let out = q
  if (b.from) out = out.gte(column, midnight(b.from))
  if (b.to && b.to < today) out = out.lt(column, midnight(addDays(b.to, 1)))
  return out
}

/** Open work whose age, counted from an instant, is in a range of days (lib/issues says how it's counted). */
function agedWithin<Q extends FilterableQuery<Q>>(q: Q, column: string, spec: string, today: string): Q {
  const b = numberBounds(spec)
  if (!b) return q
  const open = q.is('resolved_at', null)
  if (b.none) return open.is(column, null)
  const ago = (days: number | undefined) => (days === undefined ? '' : addDays(today, -Math.min(Math.max(days, 0), 36500)))
  return instantWithin(open, column, rangeSpec(ago(b.max), ago(b.min)), today)
}

// A value inside an or(…): quoted, so its commas, dots and brackets are its own.
const quoted = (v: string) => `"${v.replace(/[\\"]/g, '\\$&')}"`

/**
 * What a custom field's filter asks: or(…) bodies, all of which must hold.
 * Values sit in `custom` by field id and an empty one isn't there at all
 * (issue_custom_clean), so "no value" is null.
 */
function customConditions(field: Field, values: string[], ctx: FilterContext, today: string): string[] {
  const text = `custom->>${field.id}`
  const json = `custom->${field.id}`
  const chosen = values.filter((v) => v !== NO_VALUE)
  const empty = values.includes(NO_VALUE) ? [`${text}.is.null`] : []
  const anyOf = (conditions: string[]) => (conditions.length ? [conditions.join(',')] : [])
  switch (field.kind) {
    case 'select':
    case 'user': {
      const ids = field.kind === 'user' ? asMe(chosen, ctx.me) : chosen
      return anyOf([...(ids.length ? [`${text}.in.(${ids.map(quoted).join(',')})`] : []), ...empty])
    }
    case 'multi_select':
      return anyOf([...chosen.map((v) => `${json}.cs.${quoted(JSON.stringify([v]))}`), ...empty])
    case 'checkbox':
      // Unticked is the same as never ticked.
      if (chosen.includes('yes') === chosen.includes('no')) return []
      return chosen.includes('yes') ? [`${text}.eq.true`] : [`${text}.is.null,${text}.eq.false`]
    case 'number': {
      if (empty.length) return empty
      const b = numberBounds(chosen[0] ?? '')
      return [...(b?.min !== undefined ? [`${json}.gte.${b.min}`] : []), ...(b?.max !== undefined ? [`${json}.lte.${b.max}`] : [])]
    }
    case 'date': {
      if (empty.length) return empty
      const b = dateBounds(chosen[0] ?? '', today)
      return [...(b?.from ? [`${text}.gte.${b.from}`] : []), ...(b?.to ? [`${text}.lte.${b.to}`] : [])]
    }
    default: {
      const words = (chosen[0] ?? '').trim()
      return empty.length ? empty : words ? [`${text}.ilike.${quoted(`%${words.replace(/[\\%_]/g, '\\$&')}%`)}`] : []
    }
  }
}

/** Narrow a PostgREST issues query by the filter, and sort it. */
export function applyFilter<Q extends FilterableQuery<Q>>(query: Q, filter: IssueFilter, ctx: FilterContext): Q {
  const today = ctx.today ?? todayIso()
  let q = query
  if (filter.projects.length) q = q.in('project_id', filter.projects)
  if (filter.types.length) q = q.in('type_id', filter.types)
  const statuses = allowedStatuses(filter, ctx)
  if (statuses) q = q.in('status_id', statuses)
  // Asked for a status: open work in Triage or the Worklog has none.
  if (filter.statuses.length) q = q.or('place.in.(board,cycle),resolved_at.not.is.null')
  if (filter.priorities.length) q = q.in('priority', filter.priorities)

  q = idsOrNone(q, 'assignee_id', asMe(filter.assignees, ctx.me))
  if (filter.coassignees.length) {
    const ids = asMe(filter.coassignees.filter((v) => v !== NONE), ctx.me)
    if (!filter.coassignees.includes(NONE)) q = q.overlaps('coassignee_ids', ids)
    else q = ids.length ? q.or(`coassignee_ids.eq.{},coassignee_ids.ov.{${ids.join(',')}}`) : q.eq('coassignee_ids', '{}')
  }
  if (filter.involved.length) {
    const ids = asMe(filter.involved, ctx.me).join(',')
    q = q.or(`assignee_id.in.(${ids}),coassignee_ids.ov.{${ids}}`)
  }
  q = idsOrNone(q, 'reporter_id', asMe(filter.reporters, ctx.me))
  q = idsOrNone(q, 'created_by', asMe(filter.creators, ctx.me))

  if (filter.places.length) {
    const places = filter.places.filter((p) => PLACES.includes(p))
    const cycleIds = [...new Set(filter.places.flatMap((p) => (p === 'current' ? ctx.currentCycleIds : PLACES.includes(p) ? [] : [p])))]
    if (cycleIds.length) q = q.or(`place.in.(${places.join(',')}),cycle_id.in.(${cycleIds.join(',')})`)
    else q = q.in('place', places)
  }
  if (filter.cycles.length) {
    const ids = [...new Set(filter.cycles.flatMap((c) =>
      c === 'current' ? ctx.currentCycleIds : c === 'upcoming' ? ctx.upcomingCycleIds : [c]))]
    // No such cycle anywhere still filters (to nothing): an id no cycle has.
    q = idsOrNone(q, 'cycle_id', ids.length ? ids : [NO_ID])
  }

  q = idsOrNone(q, 'release_id', filter.releases)
  if (filter.epics.includes(NONE)) {
    const ids = filter.epics.filter((e) => e !== NONE)
    if (ids.length) {
      const noEpic = ctx.epicTypeIds.length ? `and(epic_id.is.null,type_id.not.in.(${ctx.epicTypeIds.join(',')}))` : 'epic_id.is.null'
      q = q.or(`epic_id.in.(${ids.join(',')}),${noEpic}`)
    } else {
      q = q.is('epic_id', null)
      if (ctx.epicTypeIds.length) q = q.not('type_id', 'in', `(${ctx.epicTypeIds.join(',')})`)
    }
  } else if (filter.epics.length) q = q.in('epic_id', filter.epics)
  if (filter.parents.length) q = q.in('parent_id', filter.parents)

  if (filter.labels.length) q = q.overlaps('labels', filter.labels)

  const text = filter.text.trim()
  const key = parseIssueKey(text)
  if (key) q = q.eq('key', `${key.projectKey}-${key.number}`)
  else if (text) q = q.textSearch('search', text, { type: 'websearch', config: 'simple' })

  if (filter.resolution === 'unresolved') q = q.is('resolved_at', null)
  if (filter.resolution === 'resolved') q = q.not('resolved_at', 'is', null)
  q = instantWithin(q, 'created_at', filter.created, today)
  q = instantWithin(q, 'updated_at', filter.updated, today)
  q = instantWithin(q, 'resolved_at', filter.resolved, today)
  q = dateWithin(q, 'start_date', filter.start, today)
  q = dateWithin(q, 'due_date', filter.due, today)
  // Late means still open.
  if (filter.due === 'overdue') q = q.is('resolved_at', null)
  const points = numberBounds(filter.points)
  if (points?.none) q = q.is('story_points', null)
  if (points?.min !== undefined) q = q.gte('story_points', points.min)
  if (points?.max !== undefined) q = q.lte('story_points', points.max)
  q = agedWithin(q, 'active_since', filter.age, today)
  q = agedWithin(q, 'status_since', filter.statusAge, today)
  if (filter.flagged === 'yes') q = q.not('flag_reason', 'is', null)
  if (filter.flagged === 'no') q = q.is('flag_reason', null)

  for (const [id, values] of Object.entries(filter.custom)) {
    const field = ctx.fields.find((f) => f.id === id)
    if (field) for (const condition of customConditions(field, values, ctx, today)) q = q.or(condition)
  }

  switch (filter.sort) {
    case 'created':
      return q.order('created_at', { ascending: false })
    case 'priority':
      return q.order('priority').order('updated_at', { ascending: false })
    case 'key':
      return q.order('project_id').order('number', { ascending: false })
    case 'due':
      return q.order('due_date', { nullsFirst: false }).order('priority')
    case 'rank':
      return q.order('rank')
    default:
      return q.order('updated_at', { ascending: false })
  }
}

/** Issues as CSV, for a spreadsheet. Values are quoted; formulas are defused. */
export function issuesToCsv(rows: Record<string, string | number | null>[]) {
  if (!rows.length) return ''
  const cols = Object.keys(rows[0])
  const cell = (v: string | number | null) => {
    let s = v === null ? '' : String(v)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return `"${s.replace(/"/g, '""')}"`
  }
  return [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n')
}
