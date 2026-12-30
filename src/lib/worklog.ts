// What the worklog's epics panel says of each epic, and selecting rows to
// move together (ranks for a block, the next selection). Its filters are the
// board's (lib/boardFilter).
import type { Issue, ProjectStatus } from './types'
import { categoryOf } from './issues'

/** In the Epics panel, the issues under no epic. */
export const NO_EPIC = 'none'

/** The drop target's id for an epic in the Epics panel (NO_EPIC: out of any). */
export const epicDropId = (epicId: string) => `epic:${epicId}`

export interface EpicProgress {
  total: number
  done: number
  inProgress: number
  points: number
  donePoints: number
}

/** How far along an epic is, from its issues (`children`: those under it). */
export function epicProgress(children: Issue[], statuses: ProjectStatus[]): EpicProgress {
  const p: EpicProgress = { total: children.length, done: 0, inProgress: 0, points: 0, donePoints: 0 }
  for (const c of children) {
    const category = categoryOf(c, statuses)
    p.points += c.story_points ?? 0
    if (category === 'done') {
      p.done += 1
      p.donePoints += c.story_points ?? 0
    } else if (category === 'in_progress') p.inProgress += 1
  }
  return p
}

/**
 * Ranks for `moving` (in that order) placed together into `list` (sorted by
 * rank, may hold some of them) at `index` among the rest. Evenly spread
 * between the neighbours; null when they are too close (rerank first).
 */
export function blockRanks(list: Issue[], index: number, moving: string[]): number[] | null {
  const others = list.filter((i) => !moving.includes(i.id))
  const before = others[index - 1]?.rank
  const after = others[index]?.rank
  const n = moving.length
  const at = (f: (k: number) => number) => Array.from({ length: n }, (_, k) => f(k))
  if (before == null && after == null) return at((k) => (k + 1) * 1024)
  if (before == null) return at((k) => after! - (n - k) * 1024)
  if (after == null) return at((k) => before + (k + 1) * 1024)
  const step = (after - before) / (n + 1)
  return step > 1e-6 ? at((k) => before + step * (k + 1)) : null
}

/** How a row is picked: in or out of the rest, or all from the last one picked. */
export type PickMode = 'toggle' | 'range'

/**
 * The selection after a click on `id`. `order`: the rows as listed, for a
 * range (from `anchor`, the last one picked, when it is listed with them).
 */
export function nextSelection(current: string[], id: string, mode: PickMode, order: string[], anchor: string | null): string[] {
  if (mode === 'range' && anchor && order.includes(anchor) && order.includes(id)) {
    const [a, b] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y)
    return [...new Set([...current, ...order.slice(a, b + 1)])]
  }
  return current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
}

/** What the epic menu acts on: one issue, or the selected ones. */
export interface EpicTarget {
  name: string // 'WEB-5', or '3 issues'
  epicId: string | null // the epic they share, if they share one
  hasEpic: boolean // any of them is under an epic
}

export function epicTargetOf(issues: Issue[]): EpicTarget {
  const ids = [...new Set(issues.map((i) => i.parent_id))]
  return {
    name: issues.length === 1 ? issues[0].key : `${issues.length} issues`,
    epicId: ids.length === 1 ? ids[0] : null,
    hasEpic: issues.some((i) => !!i.parent_id),
  }
}
