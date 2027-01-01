import { PLACE_LABELS, PRIORITY_LABELS, daysBetween, formatDate, isoDate, todayIso } from './constants'
import type { Issue, IssueLevel, IssuePlace, IssuePriority, IssueType, ProjectStatus, StatusCategory } from './types'

// What lists, boards and the worklog select. The description is only read by
// the issue view (ISSUE_DETAIL_COLUMNS), since it can be large.
export const ISSUE_COLUMNS =
  'id, project_id, number, key, type_id, status_id, title, priority, assignee_id, coassignee_ids, reporter_id, parent_id, ' +
  'place, cycle_id, release_id, story_points, start_date, due_date, labels, rank, custom, resolved_at, created_at, updated_at, ' +
  'flag_reason, flagged_by, flagged_at, active_since, status_since'
export const ISSUE_DETAIL_COLUMNS = `${ISSUE_COLUMNS}, description, created_by`

// The columns a client may write (the grant lists in the schema).
export type IssueWrite = Partial<
  Pick<
    Issue,
    | 'type_id'
    | 'status_id'
    | 'title'
    | 'priority'
    | 'assignee_id'
    | 'coassignee_ids'
    | 'reporter_id'
    | 'parent_id'
    | 'place'
    | 'cycle_id'
    | 'release_id'
    | 'story_points'
    | 'start_date'
    | 'due_date'
    | 'labels'
    | 'rank'
    | 'custom'
    | 'flag_reason'
  > & { description: string }
>

export const ISSUE_KEY = /^([A-Z][A-Z0-9]{1,9})-(\d+)$/

export function parseIssueKey(text: string) {
  const m = ISSUE_KEY.exec(text.trim().toUpperCase())
  return m ? { projectKey: m[1], number: Number(m[2]) } : null
}

export const byRank = (a: Issue, b: Issue) => a.rank - b.rank || a.number - b.number

/**
 * A rank between two neighbours (either may be missing: the top or the end of
 * a list). Null when they are too close to split, so the caller reranks the
 * project first (`project_rerank`).
 */
export function rankBetween(before: number | null | undefined, after: number | null | undefined) {
  if (before == null && after == null) return 1024
  if (before == null) return after! - 1024
  if (after == null) return before + 1024
  const mid = (before + after) / 2
  return mid > before && mid < after && after - before > 1e-6 ? mid : null
}

/**
 * The rank for moving `moving` into `list` (sorted by rank) at `index`,
 * ignoring where it is now. Null: rerank first.
 */
export function rankForIndex(list: Issue[], index: number, movingId: string) {
  const others = list.filter((i) => i.id !== movingId)
  return rankBetween(others[index - 1]?.rank, others[index]?.rank)
}

export function levelOf(issue: Pick<Issue, 'type_id'>, types: IssueType[]): IssueLevel {
  return types.find((t) => t.id === issue.type_id)?.level ?? 'standard'
}

export function categoryOf(issue: Pick<Issue, 'status_id'>, statuses: ProjectStatus[]): StatusCategory {
  return statuses.find((s) => s.id === issue.status_id)?.category ?? 'todo'
}

export const isDone = (issue: Pick<Issue, 'status_id'>, statuses: ProjectStatus[]) => categoryOf(issue, statuses) === 'done'

/**
 * Triage and the Worklog: where open work waits, with no status of its own.
 * Where it waits is its status; the Board or a cycle gives it one
 * (issues_guard; status_id holds a To Do status meanwhile, shown nowhere).
 */
export const waitsIn = (place: IssuePlace) => place === 'triage' || place === 'worklog'

/** Does the issue wait there, open? (Closed in the Worklog, it has its done status.) */
export const isWaiting = (issue: Pick<Issue, 'place'>, status: Pick<ProjectStatus, 'category'> | undefined) =>
  waitsIn(issue.place) && status?.category !== 'done'

/** An issue's status in words: its own, or where it waits. */
export const statusLabel = (issue: Pick<Issue, 'place'>, status: ProjectStatus | undefined) =>
  isWaiting(issue, status) ? PLACE_LABELS[issue.place] : status?.name ?? ''

/**
 * Everyone on an issue: its owner ('none' without one), then its assignees.
 * What a quick filter by person looks among.
 */
export const peopleOn = (i: Pick<Issue, 'assignee_id' | 'coassignee_ids'>) => [i.assignee_id ?? 'none', ...i.coassignee_ids]

/** The issues a person owns or is assigned to, as a query's or(…). */
export const ownedOrAssigned = (personId: string) => `assignee_id.eq.${personId},coassignee_ids.cs.{${personId}}`

const daysSince = (at: string, today: string) => Math.max(0, daysBetween(isoDate(new Date(at)), today))

/**
 * How many days the issue has been on the Board or in cycles that had begun,
 * by the viewer's own days. Null before that, when sent back to wait, and once it's done.
 */
export const issueAge = (i: Pick<Issue, 'active_since' | 'resolved_at'>, today = todayIso()) =>
  i.active_since && !i.resolved_at ? daysSince(i.active_since, today) : null

/** How many days it has had its status, or waited in Triage or the Worklog. Null once it's done. */
export const statusAge = (i: Pick<Issue, 'status_since' | 'resolved_at'>, today = todayIso()) =>
  i.resolved_at ? null : daysSince(i.status_since, today)

/** An age in words: "Today", "1 day", "12 days"; '' for none. */
export const formatAge = (days: number | null) => (days === null ? '' : days === 0 ? 'Today' : `${days} day${days === 1 ? '' : 's'}`)

/** Which issues may be the parent of an issue of this level (mirror of issues_guard). */
export function parentLevelFor(level: IssueLevel): IssueLevel | null {
  return level === 'standard' ? 'epic' : level === 'subtask' ? 'standard' : null
}

export function statusesOf(projectId: string, statuses: ProjectStatus[]) {
  return statuses.filter((s) => s.project_id === projectId).sort((a, b) => a.position - b.position)
}

export function firstStatus(projectId: string, statuses: ProjectStatus[], category: StatusCategory = 'todo') {
  return statusesOf(projectId, statuses).find((s) => s.category === category) ?? null
}

/** Labels the way issues_guard stores them: lower-case, hyphenated, unique. */
export function normaliseLabels(labels: string[]) {
  return [...new Set(labels.map((l) => l.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 50)).filter(Boolean))]
}

export const sumPoints = (issues: Pick<Issue, 'story_points'>[]) =>
  issues.reduce((sum, i) => sum + (i.story_points ?? 0), 0)

/** "/browse/KEY" — the issue's own page; `?issue=KEY` opens it over the current one. */
export const issuePath = (key: string) => `/browse/${key}`

// History (issue_events) in words: the issue's History and Work's Recent activity.
const HISTORY_FIELD_LABELS: Record<string, string> = {
  status: 'Status',
  assignee: 'Owner',
  coassignees: 'Assignees',
  priority: 'Priority',
  type: 'Type',
  place: 'Place',
  cycle: 'Cycle',
  release: 'Release',
  parent: 'Parent',
  story_points: 'Effort',
  title: 'Summary',
  due_date: 'Due date',
  labels: 'Labels',
  description: 'Description',
  flag: 'Flag',
}

// A custom field's change names the field: `custom:<name>` (issues_after_write).
const CUSTOM_CHANGE = 'custom:'

/** The field a change was to, as shown. */
export const historyLabel = (field: string) =>
  field.startsWith(CUSTOM_CHANGE) ? field.slice(CUSTOM_CHANGE.length) : HISTORY_FIELD_LABELS[field] ?? field

/** Is the issue flagged (held up, with a reason)? */
export const isFlagged = (issue: Pick<Issue, 'flag_reason'>) => !!issue.flag_reason

/** A flag's change in words: flagged, the reason changed, or the flag removed. */
export function flagChange(from: string | null, to: string | null) {
  return !to ? 'removed the flag' : !from ? 'flagged the issue' : 'changed the flag'
}

/** One side of a change, as shown: "None" for nothing, priorities and dates in words. */
export function historyValue(field: string, v: string | null) {
  if (v === null || v === '') return 'None'
  if (field === 'priority') return PRIORITY_LABELS[v as IssuePriority] ?? v
  if (field === 'due_date' || (field.startsWith(CUSTOM_CHANGE) && /^\d{4}-\d{2}-\d{2}$/.test(v))) return formatDate(v)
  return v
}

/** What someone last did to an issue, after their name: "commented", "set Status to Done". */
export function activityLine(a: { kind: 'change' | 'comment'; field: string | null; to_value: string | null }) {
  if (a.kind === 'comment') return 'commented'
  if (a.field === 'created') return 'created the issue'
  if (a.field === 'description') return 'updated the description'
  if (a.field === 'flag') return a.to_value ? 'flagged the issue' : 'removed the flag'
  if (a.field === 'place') return `moved it to ${a.to_value}`
  const field = a.field ?? ''
  const label = historyLabel(field)
  return a.to_value === null || a.to_value === '' ? `cleared ${label}` : `set ${label} to ${historyValue(field, a.to_value)}`
}
