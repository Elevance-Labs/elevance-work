// A project's workflow moves (status_transitions): open, any status may move
// to any other; restricted (projects.restricted_workflow), only the moves
// its admins allowed. Mirrors issues_guard; the database decides.
import type { Project, ProjectStatus, StatusTransition } from './types'

type Restricts = Pick<Project, 'restricted_workflow'>

/** Whether an issue may move from one status to another (staying put always may). */
export function canMove(project: Restricts, moves: StatusTransition[], from: string, to: string) {
  return from === to || !project.restricted_workflow || moves.some((m) => m.from_status_id === from && m.to_status_id === to)
}

/** The statuses an issue in `from` may move to, its own included, in order. */
export function allowedStatuses(project: Restricts, moves: StatusTransition[], statuses: ProjectStatus[], from: string) {
  return statuses.filter((s) => canMove(project, moves, from, s.id))
}

/** What has to happen before an issue is closed (issues_guard refuses it until then), in words; null when nothing does. */
export function closingNeeds(flagged: boolean, openSubtasks: number) {
  const needs = [flagged && 'remove its flag', openSubtasks > 0 && `close its open sub-task${openSubtasks === 1 ? '' : 's'}`].filter(Boolean)
  return needs.length ? needs.join(' and ') : null
}

/** A move's key in the builder: `from>to`. */
export const moveKey = (from: string, to: string) => `${from}>${to}`

/** Every move between different statuses: what restricting starts from, so nothing is blocked until unticked. */
export function everyMove(statuses: ProjectStatus[]): string[] {
  return statuses.flatMap((a) => statuses.filter((b) => b.id !== a.id).map((b) => moveKey(a.id, b.id)))
}

/** The builder's keys as project_workflow_save takes them, for statuses still there. */
export function movesToSave(keys: string[], statuses: ProjectStatus[]) {
  const ids = new Set(statuses.map((s) => s.id))
  return keys.map((k) => k.split('>')).filter(([from, to]) => ids.has(from) && ids.has(to) && from !== to).map(([from, to]) => ({ from, to }))
}

/** Statuses nothing moves into, and those nothing leaves (other than done ones): worth a word in the builder. */
export function stuckStatuses(keys: string[], statuses: ProjectStatus[]) {
  const into = (id: string) => keys.some((k) => k.endsWith(`>${id}`))
  const out = (id: string) => keys.some((k) => k.startsWith(`${id}>`))
  return {
    unreachable: statuses.filter((s, i) => i > 0 && !into(s.id)),
    deadEnds: statuses.filter((s) => s.category !== 'done' && !out(s.id)),
  }
}
