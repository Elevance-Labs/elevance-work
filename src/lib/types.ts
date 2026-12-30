// Row shapes for the tables the app reads. Kept in step with
// supabase/schema.sql: change both together.

export type AppRole = 'admin' | 'member'
export type ProjectRole = 'admin' | 'manager' | 'member' | 'viewer'
export type ProjectVisibility = 'private' | 'open'
export type ProjectFeature = 'board' | 'cycles' | 'timeline' | 'calendar' | 'releases' | 'docs' | 'development' | 'tests'
export type StatusCategory = 'todo' | 'in_progress' | 'done'
export type IssueLevel = 'epic' | 'standard' | 'subtask'
export type IssuePriority = 'highest' | 'high' | 'medium' | 'low' | 'lowest'
export type FieldKind = 'text' | 'number' | 'date' | 'select' | 'multi_select' | 'user' | 'url' | 'checkbox'
/** Where an issue sits; only a project's admins and managers move it (issues_guard). */
export type IssuePlace = 'triage' | 'worklog' | 'board' | 'cycle'
export type CycleState = 'upcoming' | 'current' | 'past'
export type ReleaseStatus = 'unreleased' | 'released' | 'archived'
export type ReleaseDecision = 'approved' | 'rejected'
export type LinkKind = 'blocks' | 'relates' | 'duplicates' | 'clones'
export type DocType = 'document' | 'spreadsheet' | 'presentation' | 'form' | 'drawing' | 'folder' | 'file'
export type NotificationKind = 'assigned' | 'mentioned' | 'commented' | 'status_changed' | 'test' | 'list_shared' | 'todo_assigned'
export type NoteColor = 'yellow' | 'orange' | 'red' | 'pink' | 'purple' | 'blue' | 'teal' | 'green' | 'gray' | 'white'
/** Who sees a saved filter: its owner, people it names, or the people of the projects it filters by. */
export type FilterVisibility = 'private' | 'people' | 'projects'
export type IssueIcon = 'epic' | 'story' | 'task' | 'bug' | 'subtask' | 'spike' | 'improvement' | 'feature' | 'code'

export type ChatEvent =
  | 'issue_created'
  | 'status_changed'
  | 'issue_assigned'
  | 'comment_added'
  | 'cycle_started'
  | 'cycle_completed'
  | 'release_released'
export type WorkspaceChatEvent = 'release_released'

export interface Profile {
  id: string
  email: string
  full_name: string
  title: string | null
  avatar_url: string | null
  app_role: AppRole
  active: boolean
  created_at: string
  /** How issues open on a wide screen (a phone is always full screen); only its owner changes it. */
  issue_view: IssueViewMode
}

export type IssueViewMode = 'modal' | 'drawer'

export interface Project {
  id: string
  key: string
  name: string
  description: string
  visibility: ProjectVisibility
  lead_id: string | null
  color: string
  archived_at: string | null
  created_at: string
  /** What its admins have turned off (lib/projectFeatures); off only hides. */
  disabled_features: ProjectFeature[]
  /** The Summary's widgets in order (components/insights/registry); null is the default. */
  summary_widgets: string[] | null
  // Test cases: the project's own lists (Settings → Tests).
  test_types: string[]
  test_levels: string[]
  test_environments: string[]
  /** How long each cycle runs, 1–8 weeks; a change applies from the upcoming cycle. */
  cycle_weeks: number
  /** Only the moves in status_transitions are allowed (else any to any); set by project_workflow_save. */
  restricted_workflow: boolean
}

export interface ProjectMember {
  project_id: string
  profile_id: string
  role: ProjectRole
}

export interface ProjectStatus {
  id: string
  project_id: string
  name: string
  category: StatusCategory
  position: number
  /** Its board column; null keeps it off the board. */
  column_id: string | null
}

/** A move a project's workflow allows (obeyed while it is restricted). */
export interface StatusTransition {
  project_id: string
  from_status_id: string
  to_status_id: string
}

/** A board column, left to right by position; it holds one or more statuses. */
export interface BoardColumn {
  id: string
  project_id: string
  name: string
  position: number
  wip_limit: number | null
}

export interface IssueType {
  id: string
  name: string
  level: IssueLevel
  icon: IssueIcon
  color: string
  archived: boolean
}

export interface Field {
  id: string
  project_id: string
  name: string
  kind: FieldKind
  options: string[]
  issue_type_ids: string[] | null
  required: boolean
  position: number
}

export interface ProjectIntegrations {
  project_id: string
  chat_webhook_url: string | null
  chat_events: ChatEvent[]
}

export interface WorkspaceSettings {
  id: boolean
  chat_webhook_url: string | null
  chat_events: WorkspaceChatEvent[]
}

/** A cycle: made, dated and moved on by cycles_sync; managers name it. */
export interface Cycle {
  id: string
  project_id: string
  number: number
  name: string
  goal: string
  state: CycleState
  start_date: string
  end_date: string
  /** When it became current (what it began with is in cycle_issues), and ended. */
  started_at: string | null
  completed_at: string | null
  created_at: string
}

export interface Release {
  id: string
  project_id: string
  name: string
  // Internal; `notes` (rich text) are the release notes, public one day.
  description: string
  notes: string
  start_date: string | null
  release_date: string
  status: ReleaseStatus
  released_at: string | null
  created_at: string
}

/** Someone who approves a release; decision null until they decide (only through release_decide). */
export interface ReleaseApprover {
  release_id: string
  profile_id: string
  decision: ReleaseDecision | null
  comment: string
  decided_at: string | null
  added_by: string | null
  created_at: string
}

export type CustomValues = Record<string, string | number | boolean | string[]>

// What lists, boards and the worklog read (no description: see IssueDetail).
export interface Issue {
  id: string
  project_id: string
  number: number
  key: string
  type_id: string
  status_id: string
  title: string
  priority: IssuePriority
  // The owner: one person answerable for it. (Named before there were assignees too.)
  assignee_id: string | null
  // The assignees: whoever else works on it, never the owner (issues_guard).
  coassignee_ids: string[]
  reporter_id: string | null
  parent_id: string | null
  place: IssuePlace
  cycle_id: string | null
  release_id: string | null
  // Shown as Effort.
  story_points: number | null
  start_date: string | null
  due_date: string | null
  labels: string[]
  rank: number
  custom: CustomValues
  resolved_at: string | null
  created_at: string
  updated_at: string
  // Flagged: held up, and why (null: not flagged). Who and when are stamped.
  flag_reason: string | null
  flagged_by: string | null
  flagged_at: string | null
  // Since when it has been on the Board or in cycles that had begun (null: not
  // yet, or sent back), and since when it has its status, or waits where it does. Stamped.
  active_since: string | null
  status_since: string
}

// The Issues page's rows: with the epic each is under (epic_id in the schema).
export interface ListedIssue extends Issue {
  epic_id: string | null
}

export interface IssueDetail extends Issue {
  description: string
  created_by: string | null
}

export interface IssueEvent {
  id: string
  issue_id: string
  project_id: string
  actor_id: string | null
  field: string
  from_value: string | null
  to_value: string | null
  from_id: string | null
  to_id: string | null
  created_at: string
}

export interface CycleIssue {
  cycle_id: string
  issue_id: string
  committed: boolean
  points_at_start: number | null
  points_at_end: number | null
  completed: boolean | null
}

export interface IssueLink {
  id: string
  source_id: string
  target_id: string
  kind: LinkKind
  created_at: string
}

export interface Comment {
  id: string
  issue_id: string
  author_id: string | null
  body: string
  created_at: string
  edited_at: string | null
  // The comment this one replies to (never itself a reply); null: not a reply.
  parent_id: string | null
}

export type ReactionKind = 'up' | 'down'

// A thumbs up or down on a comment: one per person per comment.
export interface CommentReaction {
  comment_id: string
  issue_id: string
  profile_id: string
  kind: ReactionKind
  created_at: string
}

export type DevLinkKind = 'branch' | 'commit' | 'pull_request'
export type PullRequestState = 'open' | 'draft' | 'merged' | 'closed'

// A branch, commit or pull request on GitHub that names the issue's key.
// Written only by the `github` Edge Function.
export interface DevLink {
  id: string
  issue_id: string
  kind: DevLinkKind
  repo: string
  // The branch's name, the commit's sha, or the pull request's number.
  ref: string
  title: string
  url: string
  state: PullRequestState | null
  author: string | null
  happened_at: string
  updated_at: string
  // A pull request's own branch, when it is in the same repo.
  branch: string | null
}

export interface Attachment {
  id: string
  issue_id: string
  file_name: string
  mime_type: string
  size_bytes: number
  // Where it is in the attachments bucket; null for a file from before, in Google Drive.
  storage_path: string | null
  // An old file's Google Drive link (null for a stored one).
  web_view_link: string | null
  uploaded_by: string | null
  created_at: string
  // Added with this comment (null: added to the issue directly).
  comment_id: string | null
}

export interface Doc {
  id: string
  project_id: string
  issue_id: string | null
  title: string
  url: string
  doc_type: DocType
  created_by: string | null
  created_at: string
}

/** A link on an issue to any page; no title: its address stands in (lib/webLinks). */
export interface WebLink {
  id: string
  issue_id: string
  url: string
  title: string | null
  /** The site's icon, as a data: image. */
  icon: string | null
  created_by: string | null
  created_at: string
}

export interface SavedFilter {
  id: string
  owner_id: string
  name: string
  // The list as it stood: filter, sort, grouping and columns (lib/filters).
  query: Record<string, unknown>
  created_at: string
  visibility: FilterVisibility
  /** The people a 'people' filter is for. */
  shared_with: string[]
  /** The projects a 'projects' filter names, set by the database from the query. */
  project_ids: string[]
}

/** A filter saved from a project's Worklog, Board or Cycles, for all three. */
export interface ProjectFilter {
  id: string
  project_id: string
  name: string
  // What narrows the page, by address key (lib/boardFilter).
  query: Record<string, unknown>
  /** For everyone who sees the project; else only its creator. */
  shared: boolean
  created_by: string | null
  created_at: string
}

/** A saved filter someone pinned to the navigation (private to them). */
export interface SavedFilterPin {
  profile_id: string
  filter_id: string
  position: number
  created_at: string
}

/** One row of watched_activity(): an issue you watch and its latest change or comment. */
export interface WatchedActivity {
  issue_id: string
  at: string
  actor_id: string | null
  kind: 'change' | 'comment'
  /** For a change: the history field (status, assignee, created…). */
  field: string | null
  to_value: string | null
}

// A meeting from your own Google Calendar, as the google-calendar function
// hands it over (never stored). All-day end dates are inclusive. Each
// occurrence of a repeating meeting has its own id.
export interface GoogleCalendarEvent {
  id: string
  title: string
  all_day: boolean
  start_date: string | null
  end_date: string | null
  starts_at: string | null
  ends_at: string | null
  url: string | null
  meeting_url: string | null
  location: string | null
  // Plain text.
  description: string | null
  organizer: { email: string; name: string | null } | null
  attendees: { email: string; name: string | null; response: 'accepted' | 'declined' | 'tentative' | 'needsAction' }[]
}

export interface Todo {
  id: string
  // Whoever added it; always on its list.
  owner_id: string
  title: string
  notes: string
  due_on: string | null
  done_at: string | null
  issue_id: string | null
  // An issue's todo is in the issue's project; otherwise a project of its own, or none.
  project_id: string | null
  position: number
  created_at: string
  // The list it is on, for everyone on that list; null: its owner's Inbox.
  list_id: string | null
  // Someone on its list.
  assignee_id: string | null
}

/** A todo list: its owner's, and the people's they share it with. The Inbox is not one: it is every todo of yours on no list. */
export interface TodoList {
  id: string
  owner_id: string
  name: string
  color: string
  position: number
  created_at: string
  // Everyone on it besides its owner; they see all of it, add to it and change what's on it.
  shared_with: string[]
}

export interface NoteLabel {
  id: string
  owner_id: string
  name: string
  created_at: string
}

export interface Note {
  id: string
  owner_id: string
  title: string
  body: string
  color: NoteColor
  label_ids: string[]
  project_id: string | null
  // On the dashboard.
  pinned: boolean
  // The Google Calendar meeting it is about (one per person), with its title
  // and day copied in to show.
  meeting_id: string | null
  meeting_title: string | null
  meeting_on: string | null
  // Put away (never pinned); only an archived note can be deleted.
  archived_at: string | null
  created_at: string
  updated_at: string
}

export interface Notification {
  id: string
  recipient_id: string
  actor_id: string | null
  kind: NotificationKind
  issue_id: string | null
  comment_id: string | null
  // The list shared with you, or the one the todo assigned to you is on.
  list_id: string | null
  todo_id: string | null
  detail: string | null
  read_at: string | null
  created_at: string
}

/** A device someone turned notifications on for (Web Push). The keys are never readable. */
export interface PushSubscriptionRow {
  id: string
  profile_id: string
  endpoint: string
  /** "Chrome on Android". */
  device: string | null
  created_at: string
  last_used_at: string | null
}

export type TestStatus = 'pass' | 'fail' | 'blocked' | 'skipped'

/** An end-to-end test case (WEB-T12). The last_* columns are its latest result, kept by a trigger. */
export interface TestCase {
  id: string
  project_id: string
  number: number
  key: string
  // The issue it was written for, if any.
  issue_id: string | null
  title: string
  // Plain text: the steps.
  description: string
  expected: string
  // One of the project's test_types / test_levels.
  type: string | null
  level: string | null
  // Impacted areas.
  areas: string[]
  rank: number
  last_status: TestStatus | null
  last_reason: string | null
  last_environment: string | null
  last_recorded_by: string | null
  last_recorded_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  updated_by: string | null
  // The Playwright test that automates it (set through the api function).
  script_repo: string | null
  script_path: string | null
  script_title: string | null
  automated_at: string | null
}

/** One run of a case: added, never changed; taken back only by whoever recorded it. */
export interface TestResult {
  id: string
  case_id: string
  project_id: string
  status: TestStatus
  reason: string
  environment: string | null
  source: 'manual' | 'automated'
  recorded_by: string | null
  created_at: string
  // A run's result (null: recorded in the app), and what the run saw.
  run_id: string | null
  duration_ms: number | null
  error: string | null
  artifact_url: string | null
  attempts: number
  flaky: boolean
}

export type TestRunMode = 'local' | 'cloud'

/** One run of a project's tests (WEB-R7), written only by the api function. */
export interface TestRun {
  id: string
  project_id: string
  number: number
  key: string
  environment: string
  /** Someone's run on their machine, or the cloud's. */
  mode: TestRunMode
  run_by: string | null
  repo: string | null
  branch: string | null
  commit_sha: string | null
  ci_url: string | null
  started_at: string
  finished_at: string | null
  total: number
  passed: number
  failed: number
  blocked: number
  skipped: number
  flaky: number
}

/** A change to a test case: made in the app, or through the API (with its reason). */
export interface TestCaseEvent {
  id: string
  case_id: string
  project_id: string
  actor_id: string | null
  via: 'app' | 'api'
  field: string
  from_value: string | null
  to_value: string | null
  reason: string | null
  created_at: string
}

/** What a token reaches: everything its person can (read, write), or only tests. */
export type ApiScope = 'read' | 'write' | 'tests:read' | 'tests:write'

/** A token for the api function: a person's own, or a project's CI token (no person). The token itself is never readable. */
export interface ApiToken {
  id: string
  profile_id: string | null
  project_id: string | null
  name: string
  prefix: string
  scopes: ApiScope[]
  created_by: string | null
  created_at: string
  expires_at: string | null
  last_used_at: string | null
  revoked_at: string | null
}
