// The Filter button on the Board and a cycle: the fields it offers, what each
// reads from an issue, and whether an issue passes. Any of a field's values
// will do; every field in use must agree. Another field is an entry here and
// its options in components/board/BoardFilter. Also the board's address: that
// filter, the quick ones and the grouping, so a link opens the same board.
import type { Issue } from './types'
import { NO_VALUE, joinList, splitList } from './filters'

export type BoardFilterKey = 'parent' | 'owner' | 'assignee' | 'status' | 'type' | 'labels'

/** The values ticked per field; a field with none isn't there, or is empty. */
export type BoardFilter = Partial<Record<BoardFilterKey, string[]>>

/** An issue by its id, among those the board knows (its cards and their parents). */
export type FindIssue = (id: string) => Issue | undefined

interface BoardFilterField {
  key: BoardFilterKey
  label: string
  // What NO_VALUE is called, for a field that can be empty.
  none?: string
  values: (i: Issue, find: FindIssue) => string[]
}

export const BOARD_FILTER_FIELDS: BoardFilterField[] = [
  {
    key: 'parent',
    label: 'Parent',
    none: 'No parent',
    // A sub-task is under its parent's epic too (when the board knows it), as in the epic lanes.
    values: (i, find) => {
      if (!i.parent_id) return []
      const above = find(i.parent_id)?.parent_id
      return above && find(above) ? [i.parent_id, above] : [i.parent_id]
    },
  },
  { key: 'owner', label: 'Owner', none: 'No owner', values: (i) => (i.assignee_id ? [i.assignee_id] : []) },
  { key: 'assignee', label: 'Assignee', none: 'No assignees', values: (i) => i.coassignee_ids },
  { key: 'status', label: 'Status', values: (i) => [i.status_id] },
  { key: 'type', label: 'Type', values: (i) => [i.type_id] },
  { key: 'labels', label: 'Labels', none: 'No labels', values: (i) => i.labels },
]

/** How many fields are narrowing the board. */
export const boardFilterCount = (f: BoardFilter) => BOARD_FILTER_FIELDS.filter((d) => f[d.key]?.length).length

/** Whether an issue passes every field in use. */
export function matchesBoardFilter(i: Issue, f: BoardFilter, find: FindIssue) {
  return BOARD_FILTER_FIELDS.every((d) => {
    const wanted = f[d.key]
    if (!wanted?.length) return true
    const has = d.values(i, find)
    return has.length ? has.some((v) => wanted.includes(v)) : wanted.includes(NO_VALUE)
  })
}

/**
 * The values a field offers: what the issues have, "none" when some have
 * nothing there, and whatever is ticked (its last issue may have left since).
 */
export function boardFilterValues(key: BoardFilterKey, issues: Issue[], f: BoardFilter, find: FindIssue): string[] {
  const field = BOARD_FILTER_FIELDS.find((d) => d.key === key)!
  const found = new Set(f[key])
  for (const i of issues) {
    const has = field.values(i, find)
    for (const v of has) found.add(v)
    if (!has.length) found.add(NO_VALUE)
  }
  return [...found]
}

/** 'none': one set of columns on the board; groups by status in a list. */
export type BoardGroup = 'none' | 'owner' | 'epic'

/** What narrows and groups a board, as its address says it. */
export interface BoardView {
  text: string
  people: string[] // owners or assignees, 'none' for no owner
  flagged: boolean
  group: BoardGroup
  fields: BoardFilter
}

export function boardViewFromParams(params: URLSearchParams): BoardView {
  const group = params.get('group')
  const fields: BoardFilter = {}
  for (const { key } of BOARD_FILTER_FIELDS) {
    const values = splitList(params.get(key) ?? '')
    if (values.length) fields[key] = values
  }
  return {
    text: params.get('q') ?? '',
    people: splitList(params.get('people') ?? ''),
    flagged: params.get('flagged') === 'yes',
    group: group === 'owner' || group === 'epic' ? group : 'none',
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
  for (const { key } of BOARD_FILTER_FIELDS) set(key, joinList(view.fields[key] ?? []))
  return next
}
