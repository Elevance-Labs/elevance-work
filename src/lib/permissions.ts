// Client mirror of the database's access rules (role_in_project and the RLS
// policies in supabase/schema.sql). It decides what the UI offers; the
// database decides what happens. Change both together.
import type { Profile, Project, ProjectMember, ProjectRole } from './types'

/** Mirror of role_in_project: null means the project is invisible. */
export function roleIn(project: Project, me: Profile, memberships: ProjectMember[]): ProjectRole | null {
  if (!me.active) return null
  if (me.app_role === 'admin') return 'admin'
  const member = memberships.find((m) => m.project_id === project.id && m.profile_id === me.id)?.role ?? null
  if (project.archived_at) return member || project.visibility === 'open' ? 'viewer' : null
  return member ?? (project.visibility === 'open' ? 'viewer' : null)
}

/** can_edit_project: admins, managers and members. */
const edits = (role: ProjectRole | null) => role === 'admin' || role === 'manager' || role === 'member'
/** can_manage_project: admins and managers (releases, removing what others made). */
const manages = (role: ProjectRole | null) => role === 'admin' || role === 'manager'

/** How long a comment is open after it's posted; then only admins edit or delete it (comment_locked in the database). */
export const COMMENT_EDIT_MS = 15 * 60_000

export const can = {
  editIssues: edits,
  deleteIssues: manages,
  // Viewers too: they read, comment and watch.
  comment: (role: ProjectRole | null) => role !== null,
  /** A thumbs up or down on a comment: whoever may comment. */
  react: (role: ProjectRole | null) => role !== null,
  /** Move issues between Triage, the Worklog, the Board and cycles; add them to the Board or a cycle (issues_guard). */
  planIssues: manages,
  /** Name a cycle and set its goal. */
  editCycles: manages,
  manageReleases: manages,
  deleteReleases: manages,
  /** Settings: the project, people, workflow, fields, integrations, features, the Summary's widgets. */
  manageProject: (role: ProjectRole | null) => role === 'admin',
  addDocs: edits,
  /** Share a filter saved on the Worklog, Board or Cycles with the project (project_filters_insert). */
  shareFilters: edits,
  /** Change or delete one: its creator; a shared one, managers too. */
  editFilter: (f: { created_by: string | null; shared: boolean }, me: Profile, role: ProjectRole | null) =>
    f.created_by === me.id || (f.shared && manages(role)),
  /** Write test cases and record their results (viewers read them). */
  editTests: edits,
  /** Delete a test run and its results. */
  deleteRuns: manages,
  /** While it's open (COMMENT_EDIT_MS): a comment's author edits it; its author or a manager removes it. Admins: any, any time. */
  editComment: (authorId: string | null, me: Profile, role: ProjectRole | null, open: boolean) =>
    role === 'admin' || (open && authorId === me.id),
  deleteComment: (authorId: string | null, me: Profile, role: ProjectRole | null, open: boolean) =>
    role === 'admin' || (open && (authorId === me.id || manages(role))),
  deleteAttachment: (uploadedBy: string | null, me: Profile, role: ProjectRole | null) =>
    uploadedBy === me.id || manages(role),
  /** Files go with your own comments, if you may add files to the issue (attachments_guard and the policies check both). */
  attachToComment: (authorId: string | null, me: Profile, role: ProjectRole | null) =>
    authorId === me.id && edits(role),
  /** A web link on an issue: who added it, or a manager (issue_web_links_delete). */
  deleteWebLink: (createdBy: string | null, me: Profile, role: ProjectRole | null) => createdBy === me.id || manages(role),
  deleteDoc: (createdBy: string | null, me: Profile, role: ProjectRole | null) => createdBy === me.id || manages(role),
  /** The shared calendar: the creator or a workspace admin. */
  editEvent: (createdBy: string | null, me: Profile) => createdBy === me.id || me.app_role === 'admin',
}

/** Who may own or be assigned an issue in a project: those who edit it (not viewers), and workspace admins. */
export function assignable(project: Project, profiles: Profile[], members: ProjectMember[]) {
  return profiles.filter((p) => p.active && edits(roleIn(project, p, members)))
}

/** Who may approve a release: anyone active who can see the project (release_approvers_guard). */
export function canApprove(project: Project, profiles: Profile[], members: ProjectMember[]) {
  return profiles.filter((p) => p.active && roleIn(project, p, members) !== null)
}
