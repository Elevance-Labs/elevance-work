// How the Issues page lists what a filter finds: the columns it can show, an
// issue's value in each as words (cards, CSV), and the groups it can be laid
// out in. Which columns and grouping are part of the filter (lib/filters).
import { PLACE_LABELS, PRIORITIES, PRIORITY_LABELS, formatDate, formatPoints } from './constants'
import { NO_COLUMNS, customId, customKey, type IssueFilter } from './filters'
import { formatAge, isWaiting, issueAge, statusAge, statusLabel, sumPoints } from './issues'
import { isEmptyValue } from './fields'
import type { Cycle, Field, Issue, IssueType, ListedIssue, Profile, Project, ProjectStatus, Release } from './types'

/** An epic or parent, as far as a list names one. */
export type IssueName = Pick<Issue, 'id' | 'key' | 'title' | 'project_id'>

/** What turns an issue's ids into names. */
export interface ListLookups {
  issueTypes: IssueType[]
  typeById: (id: string | null) => IssueType | undefined
  statusById: (id: string | null) => ProjectStatus | undefined
  profileById: (id: string | null) => Profile | undefined
  projectById: (id: string | null) => Project | undefined
  cycles: Map<string, Cycle>
  releases: Map<string, Release>
  epics: Map<string, IssueName>
  parents: Map<string, IssueName>
  fields: Map<string, Field>
}

/**
 * The filter for other projects: what named a status, cycle, release, epic
 * or custom field of a project no longer in it goes. Statuses go
 * by name: "In Progress" stays chosen in every project that has it.
 */
export function withProjects(f: IssueFilter, projects: string[], look: ListLookups, statuses: ProjectStatus[]): Partial<IssueFilter> {
  const gone = (projectId: string | undefined) => !!projects.length && !!projectId && !projects.includes(projectId)
  const customGone = (key: string) => gone(look.fields.get(customId(key) ?? '')?.project_id)
  const names = new Set(f.statuses.map((id) => look.statusById(id)?.name.toLowerCase()))
  return {
    projects,
    statuses: statuses.filter((s) => names.has(s.name.toLowerCase()) && !gone(s.project_id)).map((s) => s.id),
    places: f.places.filter((id) => !gone(look.cycles.get(id)?.project_id)),
    cycles: f.cycles.filter((id) => !gone(look.cycles.get(id)?.project_id)),
    releases: f.releases.filter((id) => !gone(look.releases.get(id)?.project_id)),
    epics: f.epics.filter((id) => !gone(look.epics.get(id)?.project_id)),
    parents: f.parents.filter((id) => !gone(look.parents.get(id)?.project_id)),
    custom: Object.fromEntries(Object.entries(f.custom).filter(([id]) => !gone(look.fields.get(id)?.project_id))),
    group: customGone(f.group) ? '' : f.group,
    columns: f.columns.filter((c) => !customGone(c)),
  }
}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

// In the order they are shown; the type, key and summary always lead.
export const COLUMN_LABELS = {
  project: 'Project',
  status: 'Status',
  statusAge: 'Age in status',
  age: 'Age',
  assignee: 'Owner',
  coassignees: 'Assignees',
  reporter: 'Reporter',
  priority: 'Priority',
  points: 'Effort',
  epic: 'Epic',
  parent: 'Parent',
  place: 'Place',
  cycle: 'Cycle',
  release: 'Release',
  labels: 'Labels',
  flag: 'Flag',
  start: 'Start',
  due: 'Due',
  created: 'Created',
  updated: 'Updated',
  resolved: 'Resolved',
} as const
export type BuiltInColumn = keyof typeof COLUMN_LABELS

export const DEFAULT_COLUMNS: BuiltInColumn[] = ['project', 'status', 'assignee', 'priority', 'points', 'due', 'updated']

export const columnLabel = (column: string, fields: Map<string, Field>) =>
  fields.get(customId(column) ?? '')?.name ?? COLUMN_LABELS[column as BuiltInColumn] ?? column

/** The default columns; a list of one project's issues doesn't name it on every row. */
export const defaultColumns = (oneProject: boolean): string[] => DEFAULT_COLUMNS.filter((c) => !(oneProject && c === 'project'))

/** The columns to show for a filter's `columns`: known ones, in their usual order, custom fields last. */
export function shownColumns(chosen: string[], oneProject: boolean, fields: Map<string, Field>): string[] {
  if (!chosen.length) return defaultColumns(oneProject)
  return [
    ...Object.keys(COLUMN_LABELS).filter((c) => chosen.includes(c)),
    ...[...fields.keys()].map(customKey).filter((c) => chosen.includes(c)),
  ]
}

/** `columns` for a choice: [] when it is just the default. */
export function columnsFor(chosen: string[], oneProject: boolean): string[] {
  const real = chosen.filter((c) => c !== NO_COLUMNS)
  if (!real.length) return [NO_COLUMNS]
  const usual = defaultColumns(oneProject)
  return real.length === usual.length && usual.every((c) => real.includes(c)) ? [] : real
}

const named = (i: IssueName | undefined) => (i ? `${i.key} ${i.title}` : '')

/** A custom field's value in words; '' when it has none. */
export function customText(field: Field, issue: Pick<Issue, 'custom'>, look: Pick<ListLookups, 'profileById'>): string {
  const v = issue.custom[field.id]
  if (isEmptyValue(v)) return ''
  if (field.kind === 'user') return look.profileById(v as string)?.full_name ?? 'Someone'
  if (field.kind === 'checkbox') return v === true ? 'Yes' : 'No'
  if (field.kind === 'date') return formatDate(v as string)
  return Array.isArray(v) ? v.join(', ') : String(v)
}

/** An issue's value in a column, in words; '' when it has none. */
export function columnText(column: string, i: ListedIssue, look: ListLookups): string {
  const field = look.fields.get(customId(column) ?? '')
  if (field) return customText(field, i, look)
  const day = (v: string | null) => (v ? formatDate(v) : '')
  switch (column as BuiltInColumn) {
    case 'project': return look.projectById(i.project_id)?.name ?? ''
    case 'status': return statusLabel(i, look.statusById(i.status_id))
    case 'statusAge': return formatAge(statusAge(i))
    case 'age': return formatAge(issueAge(i))
    case 'assignee': return look.profileById(i.assignee_id)?.full_name ?? ''
    case 'coassignees': return i.coassignee_ids.map((id) => look.profileById(id)?.full_name ?? 'Someone').join(', ')
    case 'reporter': return look.profileById(i.reporter_id)?.full_name ?? ''
    case 'priority': return PRIORITY_LABELS[i.priority]
    case 'points': return i.story_points === null ? '' : formatPoints(i.story_points)
    case 'epic': return named(look.epics.get(i.epic_id ?? ''))
    case 'parent': return named(look.parents.get(i.parent_id ?? ''))
    case 'place': return PLACE_LABELS[i.place]
    case 'cycle': return look.cycles.get(i.cycle_id ?? '')?.name ?? ''
    case 'release': return look.releases.get(i.release_id ?? '')?.name ?? ''
    case 'labels': return i.labels.join(', ')
    case 'flag': return i.flag_reason ?? ''
    case 'start': return day(i.start_date)
    case 'due': return day(i.due_date)
    case 'created': return day(i.created_at)
    case 'updated': return day(i.updated_at)
    case 'resolved': return day(i.resolved_at)
    default: return ''
  }
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export const GROUP_LABELS = {
  type: 'Type',
  status: 'Status',
  assignee: 'Owner',
  coassignees: 'Assignees',
  priority: 'Priority',
  cycle: 'Cycle',
  release: 'Release',
  epic: 'Epic',
  points: 'Effort',
  project: 'Project',
  reporter: 'Reporter',
  labels: 'Labels',
} as const
export type BuiltInGroup = keyof typeof GROUP_LABELS

/** Is this a grouping the list knows (a custom field may have been deleted)? */
export const canGroup = (group: string, fields: Map<string, Field>) =>
  Object.hasOwn(GROUP_LABELS, group) || fields.has(customId(group) ?? '')

export interface IssueGroup {
  key: string
  label: string
  issues: ListedIssue[]
  points: number
}

// A group an issue falls in. `order` places it; the one for "none" goes last.
interface Slot {
  key: string
  label: string
  order: (string | number)[]
}

const LAST = Number.MAX_SAFE_INTEGER
const none = (label: string): Slot => ({ key: 'none', label, order: [LAST] })
const CATEGORY_ORDER = { todo: 0, in_progress: 1, done: 2 }
const CYCLE_ORDER = { current: 0, upcoming: 1, past: 2 }

/** The groups an issue belongs in: one, or one per value for assignees, labels and multi-selects. */
function slots(group: string, i: ListedIssue, look: ListLookups, severalProjects: boolean): Slot[] {
  // A cycle or release is one project's: say whose when the list spans several.
  const inProject = (name: string, projectId: string) =>
    severalProjects ? `${name} · ${look.projectById(projectId)?.name ?? ''}` : name
  const person = (id: string | null, nobody: string): Slot => {
    const p = look.profileById(id)
    return p ? { key: p.id, label: p.full_name, order: [0, p.full_name.toLowerCase()] } : none(nobody)
  }
  const field = look.fields.get(customId(group) ?? '')
  if (field) {
    const v = i.custom[field.id]
    if (field.kind === 'checkbox') return [v === true ? { key: 'yes', label: 'Yes', order: [0] } : { key: 'no', label: 'No', order: [1] }]
    if (isEmptyValue(v)) return [none(`No ${field.name}`)]
    if (field.kind === 'user') return [person(v as string, `No ${field.name}`)]
    if (field.kind === 'number') return [{ key: String(v), label: String(v), order: [0, Number(v)] }]
    if (field.kind === 'date') return [{ key: String(v), label: formatDate(String(v)), order: [0, String(v)] }]
    return (Array.isArray(v) ? v : [String(v)]).map((x) => {
      const at = field.options.indexOf(x)
      return { key: `=${x}`, label: x, order: [at < 0 ? field.options.length : at, x.toLowerCase()] }
    })
  }
  switch (group as BuiltInGroup) {
    case 'type': {
      const t = look.typeById(i.type_id)
      return [t ? { key: t.id, label: t.name, order: [look.issueTypes.findIndex((x) => x.id === t.id)] } : none('No type')]
    }
    case 'status': {
      const s = look.statusById(i.status_id)
      // Waiting work has no status: where it waits comes first.
      if (isWaiting(i, s)) return [{ key: i.place, label: PLACE_LABELS[i.place], order: [-1, i.place === 'triage' ? 0 : 1] }]
      // Projects' statuses of the same name and kind are one group.
      return [s ? { key: `${s.category}:${s.name.toLowerCase()}`, label: s.name, order: [CATEGORY_ORDER[s.category], s.position] } : none('No status')]
    }
    case 'assignee': return [person(i.assignee_id, 'No owner')]
    case 'coassignees': return i.coassignee_ids.length ? i.coassignee_ids.map((id) => person(id, 'No assignees')) : [none('No assignees')]
    case 'reporter': return [person(i.reporter_id, 'No reporter')]
    case 'priority': return [{ key: i.priority, label: PRIORITY_LABELS[i.priority], order: [PRIORITIES.indexOf(i.priority)] }]
    case 'project': {
      const p = look.projectById(i.project_id)
      return [p ? { key: p.id, label: p.name, order: [0, p.name.toLowerCase()] } : none('No project')]
    }
    case 'cycle': {
      const c = look.cycles.get(i.cycle_id ?? '')
      if (!c) return [none('Not in a cycle')]
      const name = c.state === 'past' ? c.name : `${c.name} (${c.state})`
      return [{ key: c.id, label: inProject(name, c.project_id), order: [CYCLE_ORDER[c.state], -Date.parse(c.start_date), c.name] }]
    }
    case 'release': {
      const r = look.releases.get(i.release_id ?? '')
      return [r ? { key: r.id, label: inProject(r.name, r.project_id), order: [0, r.release_date ?? '9999', r.name] } : none('No release')]
    }
    case 'epic': {
      // An epic heads its own group.
      const epic = look.typeById(i.type_id)?.level === 'epic' ? i : look.epics.get(i.epic_id ?? '')
      return [epic ? { key: epic.id, label: named(epic), order: [0, epic.title.toLowerCase()] } : none('No epic')]
    }
    case 'points':
      return [i.story_points === null ? none('No estimate')
        : { key: String(i.story_points), label: `${formatPoints(i.story_points)} effort`, order: [0, i.story_points] }]
    case 'labels':
      return i.labels.length ? i.labels.map((l) => ({ key: `=${l}`, label: l, order: [0, l] })) : [none('No labels')]
    default: return [none('')]
  }
}

function byOrder(a: Slot['order'], b: Slot['order']) {
  for (let n = 0; n < Math.max(a.length, b.length); n++) {
    const x = a[n] ?? 0
    const y = b[n] ?? 0
    if (x === y) continue
    return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
  }
  return 0
}

/**
 * The issues in groups, each keeping the order they came in. An issue with
 * several assignees, labels (or options) is in each one's group.
 */
export function groupIssues(issues: ListedIssue[], group: string, look: ListLookups): IssueGroup[] {
  const several = new Set(issues.map((i) => i.project_id)).size > 1
  const groups = new Map<string, { slot: Slot; issues: ListedIssue[] }>()
  for (const i of issues) {
    for (const slot of slots(group, i, look, several)) {
      const g = groups.get(slot.key)
      if (g) g.issues.push(i)
      else groups.set(slot.key, { slot, issues: [i] })
    }
  }
  return [...groups.values()]
    .sort((a, b) => byOrder(a.slot.order, b.slot.order) || a.slot.label.localeCompare(b.slot.label))
    .map(({ slot, issues: list }) => ({ key: slot.key, label: slot.label, issues: list, points: sumPoints(list) }))
}
