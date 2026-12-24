// Cycles and places. A project's cycles are made and moved on by the
// database (cycles_sync): past ones, the current one and one upcoming. An
// issue sits in one place, Triage, the Worklog, the Board or a cycle, and
// only admins and managers move it (issues_guard); sub-tasks sit with their
// parent and epics stay in Triage or the Worklog.
import { PLACE_LABELS, daysBetween, todayIso } from './constants'
import { waitsIn } from './issues'
import { featureOn } from './projectFeatures'
import type { BoardColumn, Cycle, Issue, IssueLevel, IssuePlace, Project, ProjectStatus } from './types'

export const currentCycle = (cycles: Cycle[]) => cycles.find((c) => c.state === 'current') ?? null
export const upcomingCycle = (cycles: Cycle[]) => cycles.find((c) => c.state === 'upcoming') ?? null
/** Finished cycles, latest first. */
export const pastCycles = (cycles: Cycle[]) => cycles.filter((c) => c.state === 'past').sort((a, b) => b.number - a.number)
/** The cycles that take issues: the current one, then the upcoming one. */
export const openCycles = (cycles: Cycle[]) => [currentCycle(cycles), upcomingCycle(cycles)].filter((c): c is Cycle => !!c)

/** Whole days left in a cycle, today included; 0 once it has ended. */
export function cycleDaysLeft(cycle: Pick<Cycle, 'end_date'>, today = todayIso()) {
  return Math.max(0, daysBetween(today, cycle.end_date) + 1)
}

/** A cycle by its state, in a few words: "Cycle 4 · current". */
export function cycleLabel(cycle: Pick<Cycle, 'name' | 'state'>) {
  return cycle.state === 'past' ? cycle.name : `${cycle.name} (${cycle.state})`
}

/** A place an issue can be moved to: a key for menus and selects, and words. */
export interface PlaceTarget {
  key: string
  place: IssuePlace
  cycleId: string | null
  label: string
}

/** The key of where an issue sits (`cycle:<id>` for a cycle). */
export const placeKey = (i: Pick<Issue, 'place' | 'cycle_id'>) => (i.place === 'cycle' ? `cycle:${i.cycle_id}` : i.place)

/**
 * Where an issue of this level may be put, given the features on: Triage and
 * the Worklog always, the Board and the open cycles when on. Epics stay in
 * Triage or the Worklog; sub-tasks go nowhere on their own.
 */
export function placeTargets(project: Pick<Project, 'disabled_features'>, cycles: Cycle[], level: IssueLevel | undefined): PlaceTarget[] {
  if (level === 'subtask') return []
  const targets: PlaceTarget[] = [
    { key: 'triage', place: 'triage', cycleId: null, label: PLACE_LABELS.triage },
    { key: 'worklog', place: 'worklog', cycleId: null, label: PLACE_LABELS.worklog },
  ]
  if (level === 'epic') return targets
  if (featureOn(project, 'board')) targets.push({ key: 'board', place: 'board', cycleId: null, label: PLACE_LABELS.board })
  if (featureOn(project, 'cycles')) {
    for (const c of openCycles(cycles)) targets.push({ key: `cycle:${c.id}`, place: 'cycle', cycleId: c.id, label: cycleLabel(c) })
  }
  return targets
}

/** The issue write for a target: its place, and the cycle when it's one. */
export const placePatch = (t: Pick<PlaceTarget, 'place' | 'cycleId'>) => ({ place: t.place, cycle_id: t.cycleId })

/**
 * Would this move put an issue with no owner on the Board or in a cycle
 * (mirror of issues_guard, which refuses it)?
 */
export const needsOwner = (i: Pick<Issue, 'assignee_id' | 'place' | 'cycle_id'>, to: Pick<Issue, 'place' | 'cycle_id'>) =>
  !i.assignee_id && !waitsIn(to.place) && placeKey(i) !== placeKey(to)

/** Where an issue sits, in words: "Triage", "Board", "Cycle 4". */
export function placeName(i: Pick<Issue, 'place' | 'cycle_id'>, cycles: Cycle[]) {
  if (i.place !== 'cycle') return PLACE_LABELS[i.place]
  return cycles.find((c) => c.id === i.cycle_id)?.name ?? PLACE_LABELS.cycle
}

/** The board's columns, left to right, each with its statuses in workflow order. */
export interface ColumnWithStatuses extends BoardColumn {
  statuses: ProjectStatus[]
}

export function boardColumns(columns: BoardColumn[], statuses: ProjectStatus[]): ColumnWithStatuses[] {
  return [...columns]
    .sort((a, b) => a.position - b.position)
    .map((c) => ({ ...c, statuses: statuses.filter((s) => s.column_id === c.id).sort((a, b) => a.position - b.position) }))
}

/**
 * The status a card takes when dropped in a column: its own if the column
 * holds it, else the column's first it may move to (the workflow's `allowed`);
 * null when it may move to none of them.
 */
export function statusForColumn(column: ColumnWithStatuses, currentStatusId: string, allowed: (statusId: string) => boolean = () => true) {
  if (column.statuses.some((s) => s.id === currentStatusId)) return currentStatusId
  return column.statuses.find((s) => allowed(s.id))?.id ?? null
}
