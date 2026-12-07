// Plain helpers the Summary's widgets share: periods and links into the
// issue list.
import { addDays } from '../../lib/constants'
import { EMPTY_FILTER, filterToSearch, type IssueFilter } from '../../lib/filters'
import type { Project } from '../../lib/types'

/** A period: a preset number of days back to today, or a custom from–to. */
export interface Period {
  // A preset ('30' days, 'cycle', 'all', …) or 'custom'.
  mode: string
  from: string
  to: string
}

export function presetPeriod(mode: string, today: string): Period {
  const days = Number(mode)
  return { mode, from: Number.isFinite(days) ? addDays(today, -(days - 1)) : today, to: today }
}

/** The workspace's issue list, filtered so and to the project. */
export function issuesHref(project: Pick<Project, 'id'>, filter: Partial<IssueFilter>) {
  return `/issues?${filterToSearch({ ...EMPTY_FILTER, ...filter, projects: [project.id] })}`
}
