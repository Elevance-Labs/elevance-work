// The parts of a project its admins can turn off (projects.disabled_features).
// Off only hides a part in the app (and stops issues being moved into the
// Board or a cycle while it is off): its data stays (an issue keeps its
// release while Releases is off) and nobody's access changes. Triage and the
// Worklog are always there. A new project starts with every one off
// (project_create).
import type { Project, ProjectFeature } from './types'

export interface FeatureInfo {
  key: ProjectFeature
  label: string
  help: string
}

// In the order of their tabs (ProjectLayout).
export const FEATURES: FeatureInfo[] = [
  { key: 'board', label: 'Board', help: 'Work pushed from the worklog, in the board’s columns; it flows until done.' },
  { key: 'cycles', label: 'Cycles', help: 'Back-to-back time boxes of the length you set; open work rolls into the next.' },
  { key: 'timeline', label: 'Timeline', help: 'Epics on a calendar of months.' },
  { key: 'calendar', label: 'Calendar', help: 'The project’s dates beside your meetings.' },
  { key: 'releases', label: 'Releases', help: 'Versions, their notes and dates. Off hides the release field on issues; the values are kept.' },
  { key: 'docs', label: 'Docs', help: 'Google Docs, Sheets, Slides and Drive files linked to the project.' },
  { key: 'development', label: 'Development', help: 'GitHub pull requests, branches and commits that name an issue’s key. Off hides them on issues too; they are still recorded.' },
  { key: 'tests', label: 'Tests', help: 'End-to-end test cases and their runs. Off hides them, on issues too; tools can still record.' },
]

type WithFeatures = Pick<Project, 'disabled_features'>

/** Every feature: what a new project starts without. */
export const ALL_FEATURES: ProjectFeature[] = FEATURES.map((f) => f.key)

export function featureOn(project: WithFeatures | null | undefined, feature: ProjectFeature) {
  return !(project?.disabled_features ?? []).includes(feature)
}

/** The project's disabled list with one feature turned on or off, in a stable order. */
export function withFeature(project: WithFeatures, feature: ProjectFeature, on: boolean): ProjectFeature[] {
  const off = new Set(project.disabled_features ?? [])
  if (on) off.delete(feature)
  else off.add(feature)
  return FEATURES.map((f) => f.key).filter((k) => off.has(k))
}

// The project tab each feature is, by its path under /projects/:key.
const TAB_OF: Record<string, ProjectFeature> = {
  board: 'board',
  cycles: 'cycles',
  timeline: 'timeline',
  calendar: 'calendar',
  releases: 'releases',
  docs: 'docs',
  development: 'development',
  tests: 'tests',
}

/** The feature a path under the project belongs to (`releases/abc` → releases), if any. */
export function tabFeature(subpath: string): ProjectFeature | null {
  return TAB_OF[subpath.split('/').filter(Boolean)[0] ?? ''] ?? null
}

/** A link to one of a project's tabs, or its Summary when that tab is off. */
export function projectTabHref(project: Pick<Project, 'key' | 'disabled_features'>, tab: ProjectFeature) {
  const base = `/projects/${project.key}`
  return featureOn(project, tab) ? `${base}/${tab}` : base
}
