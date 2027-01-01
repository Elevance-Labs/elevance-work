# CLAUDE.md — Project Map for AI Agents

Orientation for an agent planning work in this repo. **Read this first; read code
second.** It is deliberately high-level: modules, roles, boundaries and rules —
never line-level detail. Anything granular belongs in the code or `README.md`
(the human-facing product and setup doc, which stays the source of truth for
behaviour).

---

## 1. What this is

- In-house **work tracker** for Elevance Labs (replaces Jira Software free tier).
  Sibling of `el-support` and `el-people`; same stack and conventions.
- Modules: **projects** (no kinds: Triage and a Worklog always; a Board
  and/or Cycles as features), **issues** (types by level, custom
  fields, one owner and any number of assignees, links, web links, watchers, history, flags: held up, with a reason, tinted
  everywhere listed; each in one **place**: triage, worklog, board or a
  cycle, moved only by admins and managers; members add to Triage or the Worklog),
  **worklog** (Triage above the Worklog, the open cycles between them; no status in either: where it waits is its status; accept / decline; the board's filters; an Epics panel, E; rows selected and moved together),
  **board** (custom columns, each holding one or more statuses),
  **cycles** (Linear-style: back to back, a length per project, made and
  rolled over by the database; past, current, one upcoming),
  **timeline** (epics), **releases** (rich-text notes on top, approvers
  who approve or reject, locked once approved; the Summary's outlook beside), **summary** (project intelligence: widgets a
  project's admins choose, incl. the classic reports; no Reports tab), **docs** (links to Google files; New opens Google's create page, then asks for the link),
  **development** (GitHub pull requests, branches and commits naming the project's issues; also on the issue and its card),
  **project features** (Board, Cycles, Timeline, Calendar, Releases, Docs, Development, Tests, in the order of their tabs; all off for a new project; no project Issues tab: the workspace list filters by project),
  **workflow** (any status to any other, unless an admin restricts the moves: `status_transitions`, enforced by `issues_guard`),
  **tests** (each project's end-to-end test cases, `WEB-T12`, edited as a
  spreadsheet; grouped by type, level, area or issue; manual results per
  environment; also on their issue; a feature (off hides it); written by AI
  tools, the Playwright reporter and CI through `api` with API tokens:
  runs, script links, a case's history),
  **project filters** (saved from the Worklog, Board or a cycle, one set
  for all three; shared with the project or private),
  **issue lists and saved filters** (any field, custom ones too; grouping and columns saved along; private, for named people, or for the filtered projects' people; pinned to the navigation per person), **calendar** (meetings only from each
  person's own Google Calendar, read-only; beside them epics, issues,
  releases and todos; no app-made events; release dates pushed to the
  company Google Calendar; also a project tab), **todos** (an Inbox
  and lists; a list can be shared with people, who work on all of it and can
  be assigned its todos; shown on their issue; optionally a project;
  Today / Tomorrow / This week views), **notes**
  (private; own labels; pinned to Home; linked to a project and/or
  one Google meeting), **search** (Cmd/Ctrl+S) and **create** (Cmd/Ctrl+K),
  **Help Center** (guides in Markdown, searchable, over any page),
  **Home** (the meeting now with its note; agenda, todos, issues,
  pinned notes; on a phone a compact day view), **Work** (your project
  cards; My issues and Recent activity on what you watch), **notifications** (in-app, live; pushed to devices; Google
  Chat), **admin**
  (people, issue types, workspace; a header button, admins only).
- Navigation: the sidebar is Home, Calendar, Work, Todos, Notes, then
  Issues with your pinned views. Below `md` a bottom bar (`BottomNav`) holds
  Home, Work, Todos, Notes; the drawer keeps the full sidebar.
- Stack: **React 19 + Vite + MUI + TypeScript** on the front, **Supabase**
  (Postgres + RLS, Auth, Realtime, Edge Functions) behind it.
- Deployed as a static SPA to **GitHub Pages**; `HashRouter`.

## 2. Ground rules an agent must not break

- **Security is enforced in the database, not the UI.** `src/lib/permissions.ts`
  mirrors `role_in_project` and the policies; a UI change that grants access is
  not a feature until the SQL agrees, and `test/sql/` proves it.
- **The anon key is public.** Every table revokes `anon`; nothing is reachable
  without a bound, active profile.
- **Login is bound by company email.** `bind_profile` links an auth user to the
  active profile with that email (Google only). Role, email and access change
  only by a workspace admin (`profiles_guard`); the last active admin can't be
  removed.
- **Project access is one function.** `role_in_project` (workspace admin → admin
  everywhere; else membership; open project → viewer; archived → viewer at
  most). Roles: admin (settings) › manager (releases; triage and placing
  issues; naming cycles; removing others' work) › member (edits; adds
  to Triage or the Worklog) › viewer (reads, comments). Policies use `can_view_project` /
  `can_edit_project` / `can_manage_project` / `can_admin_project` /
  `can_view_issue` / `can_edit_issue`. Never inline a new rule in a policy.
- **Business rules live in triggers.** `issues_guard` numbers issues, fills
  defaults, enforces the hierarchy, place (members add to Triage, the default, or the Worklog; only
  managers move between places; sub-tasks follow; epics stay in Triage /
  Worklog; no pushing into a Board or Cycles that are off; reopening from a
  past cycle → worklog), status by place (open work in Triage / Worklog has
  none: `status_id` holds the first To Do, shown nowhere, and it starts there
  when planned; managers close and reopen in the Worklog, epics included;
  done stays done; history says "Worklog" for it, `issue_status_label`),
  cycle, release, owner and assignee rules (assignees never include the
  owner; nothing goes to the Board or a cycle without an owner, or loses it
  there; a planned sub-task takes its parent's), checks
  custom values (`issue_custom_clean`), stamps `resolved_at` and a flag's
  who / when (a flag always has a reason), refuses closing what's flagged
  or has open sub-tasks (an epic's issues don't count; the app asks first,
  `components/issue/closing`), and an issue's ages
  (`active_since`: on the Board or in a begun cycle, cleared when sent back;
  `status_since`: its status, or where it waits).
  `issues_after_write` writes history, watchers, notifications and Chat calls,
  and posts a flag's change as a comment by the actor (whose own trigger
  notifies).
  `comments_guard` keeps replies one level deep, on their comment's issue,
  and 15 minutes after a comment was posted refuses editing or deleting it
  to all but the project's admins (`comment_locked`, which `attachments_guard`
  also asks before adding a file to one; mirrored by `COMMENT_EDIT_MS` in
  `lib/permissions`); an issue's deletion still takes its comments.
  `test_cases_guard` numbers test cases (`KEY-T<n>`) and checks type, level
  and issue against the project; `test_results_guard` fills the result's
  project and author and wants a reason for a fail or block;
  `test_results_after_write` copies the latest result onto its case
  (`last_*`, never client-writable).
  A save's notifications go through `notify_people`: one statement (one
  `push-send` call per save), one per person (assigned > mentioned > status
  changed > commented; the save's new status in `detail`), as in Support.
  Don't add per-person inserts.
  Client checks are a convenience.
  **Import mode** (`public.importing()`: nobody signed in and
  `app.importing` on, only `scripts/jira-import` sets it): rows keep their
  own numbers, dates and people, may sit in a past cycle, and the
  after-write triggers write no history or watchers; `notify_people`,
  `chat_notify`, `workspace_chat_notify` and `call_function` send nothing.
  Every other rule still applies. Afterwards an import runs
  `issue_ages_from_history` (its issues' ages, from their history).
- **A project feature turned off only hides it.** `disabled_features` hides
  a tab and its UI (Releases off: the issue's Release field, release widgets,
  release dates on calendars; Tests off: an issue's test cases; Development
  off: an issue's Development and the cards' pull request mark); no data
  changes and nobody's access does (`issues_guard` only refuses moving
  issues *into* a Board or Cycles that are off; the worklog lists what's
  left there). Check `featureOn` where a feature shows; never delete or
  null data for it.
- **Some state changes only through RPCs.** Projects are created only by
  `project_create` (every feature off unless it says); a workflow's moves
  and whether they're enforced only by `project_workflow_save`; cycles are made, dated and moved on only by
  `cycles_sync` / `cycles_sync_all` (which also write `cycle_issues` and
  roll open work over; clients only rename / set a goal, managers); status /
  column / field order only by `project_statuses_reorder` /
  `board_columns_reorder` / `fields_reorder`; leaving someone else's
  todo list only by `todo_list_leave`, adding people to one by
  `todo_list_add_people` (anyone on it); ranks renumber via
  `project_rerank` (test cases: `test_cases_rerank`); a release approver's decision only by `release_decide`,
  and back to pending by `release_request_approval` or an issue moving in or
  out of the release (`issues_release_changed`). `release_approvers_guard` and
  `releases_guard` keep an approved release locked and unreleasable until
  every approver approved. A test result is never updated, only added or
  (its recorder's) deleted.
- **Some rows are written only by Edge Functions (service role).**
  `calendar_connections` (no client grants at all: encrypted Google refresh
  tokens, used only for their owner's own calendar), `releases.google_event_id`, and
  `issue_dev_links` (the `github` function; no client write grants),
  `test_runs` and the results in them, a case's script link, and cases or
  results named for a token's person (the `api` function: the triggers
  take the author it names only when nobody is signed in). `api_tokens`
  only through `api_token_create` / `api_token_revoke` (only a hash is
  kept; `api_token_use` / `api_token_role` are the function's alone). History
  (`issue_events`), `cycles`, `cycle_issues` and `notifications` only by triggers / RPCs
  (`send_test_notification` is the one a person causes, to themselves).
  `push_subscriptions` only through `save_push_subscription` (which also hands
  a shared browser to whoever turned it on last); clients never read the keys.
- **An app acting for a person is held back by the database.** A session with
  a `client_id` claim (ChatGPT or Claude by OAuth, or one the `api` function
  mints for a token) is `via_api()`: `is_admin` and `can_admin_project` say
  no, and restrictive `*_delete_not_via_api` policies refuse deletes. Such a
  session can reach PostgREST directly, so the limits must be in SQL: a new
  table people can delete from gets that policy, and an RPC an app mustn't
  use refuses `via_api()`. The `api` function refuses the app's own sessions;
  the functions the app calls refuse apps' (`viaApi` in `_shared/jwt.ts`).
- **Column grants are the write allow-list.** A new column is not writable from
  the app until added to the `grant insert / update (...)` list — and must not be
  if clients mustn't set it.
- **Internal functions are never callable by clients.** The init migration
  revokes execute on every function and grants back only the RLS helpers and
  RPCs. Supabase grants execute on new functions by default: every migration
  that adds one must revoke it (`call_function` carries the functions' shared
  secret).
- **Meetings are Google's, never the app's.** There is no events table and
  nothing in the app creates a calendar event; meetings are read per person
  through `google-calendar` and never stored (a note keeps the meeting's id,
  title and day). Don't reintroduce app-owned calendar events.
- **Google is never in the write path.** The database queues Chat / Calendar
  calls through pg_net (`call_function`, a no-op until the Vault secrets exist,
  and never raises). Webhook URLs are bearer secrets: only project / workspace
  admins read them; functions read them with service role.
- **Stored HTML is untrusted.** Descriptions and comments are sanitised on save
  and on render (`lib/richText.ts`); only mention spans keep data attributes.
  Chat text is escaped in `notify-chat`.
- **One shell, four apps.** The theme (indigo, Inter from `src/fonts.css`, bold `h5` titles) and
  the layout (header: switcher, logo, account button with name and role;
  tinted current page; navigation that folds to a rail from **Collapse** at its
  foot, via `components/useNavCollapsed`, one localStorage key shared by the
  apps; the first load is the app's icon over a running bar, `Splash` in `components/common`)
  match Work, Support, People and Grow. A change to either belongs in all four.
  Exceptions for now: Grow still has Roboto; the phone bottom bar (`components/BottomNav`),
  the Admin header button and the Help and Feedback buttons above Collapse are
  Work's alone, to move to the siblings once settled.
- **A project's page scrolls below its tabs.** `Layout` makes `/projects/…`
  as tall as the screen and `ProjectLayout` owns the scroller
  (`data-project-page`), under `FILLS_SCREEN` (`components/layoutContext`; a
  shorter screen scrolls whole). A page that fills it takes
  `calc(100% - PAGE_GAP)` (board, timeline); section headers use `stickyHead`,
  inside `overflow: 'clip'` (`hidden` breaks them); sticky offsets start from
  `--page-top`. `/browse/…` fills the screen too from `lg`.
- **An issue scrolls under its bar.** `IssueView` lays out its own scrolling
  (dialog, side panel, page): the bar stays put; from `lg` the issue and its
  fields are two scrollers, narrower one. Its containers never scroll or pad.
- **Light, dark or system.** `theme.ts` has both colour schemes (no CSS
  variables, so `theme.palette` is the mode in use); `ThemeProvider` takes
  `themeSettings` (one localStorage key, `elevance.theme`, shared by the
  apps); `components/ThemeModeSwitch` is its control in the account menu.
  Colours come from the palette (`background.subtle` / `muted` for tints,
  `divider`, `text.*`); a fixed hex is for brand or data only, and a tint that
  must differ by mode uses `applyStyles('dark', …)` or `palette.mode`
  (note colours carry a dark shade in `lib/notes.ts`).
- **One of four apps.** `lib/suite.ts` lists the suite (Work, Support,
  People, Grow), where each lives (the sibling folder, or `VITE_SUITE_*_URL`) and the
  `?sso=<company email>` hand-over; `components/AppSwitcher` is the grid icon
  before the logo, hidden when running installed (`components/useStandalone`). `AuthProvider` takes the hint once at load, strips it from
  the address and, with no session, goes to Google with `login_hint` and no
  chooser. The hint is never trusted: binding decides who gets in.
- **Installable (PWA).** `vite.pwa.ts` (build plugin, no dependency) emits
  `manifest.webmanifest` and `sw.js`; `src/pwa.ts` registers it, keeps the
  browser's install offer, and `components/UpdatePrompt` offers a waiting build.
  `components/InstallApp` is the Install button (nav foot beside Collapse;
  a dismissible banner atop the phone navigation): the browser's dialog where
  it has one, else steps from `lib/install.ts`; hidden when running installed. The worker caches the
  app's own files only, **never a Supabase response**, and stays inside its
  own folder (sibling apps share the origin). A page load is answered from
  the stored build (the network only when nothing is stored), so a deploy
  reaches people through `UpdatePrompt`: see §10 on migrations. It also shows pushes (always a
  notification: Safari revokes silent ones), sets the icon badge, and a tap
  only ever opens a page of this app. Icons in `public/icons/` (incl.
  `badge-96.png`, the status-bar silhouette). `index.html`'s viewport keeps
  `viewport-fit=cover` (without it iOS reports every safe-area inset as 0);
  fixed bars and sheets pad with `env(safe-area-inset-*)`.
- **The built page locks itself down.** CSP is added at build time
  (`vite.config.ts`, which also preconnects to Supabase); the app refuses to run framed (`main.tsx`). New external
  hosts go in that policy; `script-src` is never widened. No `console` in `src/`.

## 3. Layout

| Path | Role |
|---|---|
| `src/pages/` | One file per route. Fetches its own data, owns page state. Every page but Home loads as its own chunk (`src/lazyPages.ts`, through `components/lazyPage`: reloads once if a deploy removed a chunk; the sidebar's pages are preloaded when idle). |
| `src/pages/` (top) | `Work` (project cards, My issues / Recent activity, `?tab=`), Issues, Calendar, BrowseIssue, Login, `Authorize` (an app asks to be connected). |
| `src/pages/home/` | Dashboard (Home: wide panels, or `PhoneHome` below `md`), Todos, Notes. |
| `src/pages/project/` | `ProjectLayout` (header, tabs, project context) and its tabs: Summary, Worklog, Board, Cycles, Timeline, Calendar (`ProjectCalendar`), Tests, Development (GitHub's work beside its issues), Releases, ReleaseDetail, Docs, Settings (its sections a menu on the left, chips on a phone; incl. Features with the cycle length, Workflow with its moves builder, Board columns, Data (labels: delete the unused; home for more project data), and the test lists); a tab whose feature is off is hidden. The header is the project's name (no key, no role). `IssuesRedirect` (old `/issues` links → the workspace list filtered to the project). `NotesRedirect` (old `/notes` links). |
| `src/pages/admin/` | `AdminLayout` (tabs) over People, issue types, workspace settings (workspace admins). |
| `src/components/` | Shell (`Layout`; `BottomNav`, the phone's four tabs), `IssueRow` (one issue on a line, optional second line), `TypeGlyph` (the issue types' line icons, in the type's colour, adjusted to be legible in either mode; shown through `IssueBits`' `TypeIcon`; a new icon also goes in `issue_types`' check), `DevLinkBits` (a pull request, branch or commit on a line; `PullMark`, a card's; copying a key and where to put it), `PeopleFilter` (the avatar quick filter, board and worklog, by owner or assignee: you first, No owner last if any has none, a +N menu), `CreateProject`, `NotificationsBell` (feed in two tabs, Activity and Mentions; offers device notifications, says when they stopped), `NotificationSettings` (account menu: this device on / off / test, your devices), `usePushDevice` (this device's real state, checked with the server; `forgetPushDevice` on sign-out), `InstallApp` (install button, phone banner, steps), `FeedbackDialog` (report a bug or suggestion; its button is in `Layout`, at the navigation's foot, beside Help), `Copyable` (a labelled box of text with a Copy button), `statusTint` (a status's colours; the issue's Status field filled with them), `LongText` (read-only rich text cut short with a button for the rest: descriptions, comments), issue view, create dialog, pickers, cards, charts, docs list, rich text, `TodoList` (one view of a todo store: a list or smart view, what's due, or one issue's; the project, list and assignee pickers), `ThemeModeSwitch` (account menu: light / dark / system), `Reorder` (a short list put in order by dragging a row's handle, mouse, touch or keyboard: settings lists, the Summary's widgets; `useReorder` shows the new order while it saves; use it rather than up / down arrows), `SearchDialog` (Cmd/Ctrl+S), `CreateMenu` (the Create button and Cmd/Ctrl+K: 1 issue, 2 todo, 3 note). |
| `src/components/home/` | Home's parts: `useAgenda` (meetings, releases, issues and todos due, overdue, noted meetings, ticking), `AgendaRow`, `NowPanel` / `NowCard` (the meeting now, wide / phone), `PhoneHome` (date line, meeting card with its note in a sheet, seven-day strip `?date=`, the day's agenda). |
| `src/components/calendar/` | `CalendarView` (week / day / month, layers, period in the URL; the Calendar page and the project tab), `ItemDialogs` (a meeting with its guests and note, a release, a todo), `useItemDialog` (what a click opens: always a dialog; an issue via `?issue=`). |
| `src/components/issue/` | `Flag` (the reason dialog, the flag button beside the issue's title: lit when flagged, opens why, edit, remove) and `flagging` (saving a flag, a card menu's Flag group, `flaggedSx`: the tint every list gives a flagged issue; `FlagMark` in `IssueBits` is its icon). `MoveDialog` (⋯ → Move…: where admins and managers send it; the view shows no Place field). `ReleaseField` (open releases, past ones on request, in a short menu). `WaitingStatus` (the Status field in Triage / Worklog: where it waits, close, reopen) and `unplanning` (asks before started work moved back there loses its status). `owning` (asks who owns what's planned without an owner). `closing` / `ClosingDialog` (asks to remove the flag and close the open sub-tasks of what's being closed; anything that sets a status goes through its `ask`). The issue view (empty sections fold into quick-add buttons under the title; two columns from `lg` in the dialog and side panel alike, else one column in reading order; on a phone or in the side panel then a fixed top bar and comments / history as a sheet pinned to the foot; an unsaved description is kept as a draft, `lib/drafts`) and its parts: comments (threads one level deep; the latest 5, then 10 more at a time; with their files and thumbs up / down), history, attachments (`AttachmentList`, shared with comments; `AttachmentViewer`: images, text, CSV, PDF, else download only), relations (children, links), web links (`WebLinks`: any page, its title suggested and icon shown by `link-preview`, neither holding up the add), test cases (the issue's own sheet; folded like the other sections while empty), development (GitHub links, read-only; a card under the fields, folded while empty; without a pull request, the key to copy and how to use it). |
| `src/components/tests/` | `TestSheet` (the spreadsheet: selection, keys, copy / paste as TSV, undo, drag to reorder, statuses, group headers, the Automated column; rows keyed by group and id, since a case can be in several area groups; focus kept in a hidden textarea), `editors` (text, choice, areas over a cell), `TestBits` (status pill, counts bar, environment select, a case's history: results with their runs, and changes), `Runs` (the Tests tab's runs and a run's results), `useTestCases` (load, Realtime, optimistic writes with temporary ids), `useEnvironment` (per project, in localStorage). `components/ApiTokens` is the token manager: account menu → API tokens (yours), project settings → Tests (CI tokens). |
| `src/components/help/` | The Help Center: `HelpDialog` (the modal at `?help=`: guides, search, sections; full screen on a phone) and `GuideView` (a guide; its links open other guides or the tokens / feedback dialogs; Markdown read by the `api` function's `markdown.ts`). |
| `src/help/` | The guides, one Markdown file each in `guides/`, their `images/`, and `index.ts` (reads them, fills in this build's addresses; imported only by lazy parts). How to write one: its `README.md`. Public files: no secrets. An app or API change updates its guide (`test/help.test.tsx` wants every API tool named). |
| `src/components/todos/` | `TodoComposer` (the one-line add bar: icons for due day, issue, project, list, and on a shared list its assignee, that become chips; busy while saving, so Enter adds once), `TodoBits` (due-day, list and assignee menus), `ListPeople` (who is on a list; anyone on it adds people, its owner takes them off), `useTodos` (load and write), `useTodoLists` (the lists you're on; `useLiveTodos`: others' changes, on the Todos page). |
| `src/components/board/` | `IssueBoard`: issues in the board's columns (the Board's, or one cycle's), or as a list (by status, owner or epic, never by assignee; a cycle's default, the switch beside Group by): drag or a card's menu sets the column's status, lanes, filters, live; a manager's card menu sends it elsewhere. `BoardFilter`: the Filter button, the worklog's too (fields left, options right, a count of fields in use; its fields in `lib/boardFilter`; Add field's choice in localStorage, never its values); filters and grouping in the address. `ProjectFilters`: the Saved button, the worklog's too (applies, saves, renames, shares, deletes the project's saved filters; the applied one in `?saved=`). `usePulls`: each card's pull request, with Development on. `Subtasks`: a card's sub-tasks within it (done / total, opened to list them with their statuses; on a list's row too); never cards of their own; `?subtasks=yes` opens them all; an open one whose parent isn't there brings it. |
| `src/components/issuelist/` | The Issues page's parts (`IssueSearch` puts them together and reads the issues; a grouped list reads them all, up to a cap): `FilterBar` (a chip per filter, More for the rest), `editors` (what a chip opens), `ViewControls` (group, sort, columns), `IssueTable` (table or cards, groups that fold; a column shows its own field only), `SavedFilters` (the menu, the open one by `?saved=`, who sees it), `useListData` (fields, cycles, releases, epics of every project you see; parents as mentioned), `useDraft` (typing that waits for a pause). |
| `src/components/worklog/` | `Epics`: the worklog's Epics panel (filter by epic, open one, drop rows to move them there, create an epic), a row's epic chip, the menu that sets or removes it (one issue or a selection). |
| `src/components/releases/` | The release page's parts: `ReleaseNotesCard` (the notes on top: view, write with a draft from done issues, copy, Google Doc), `ApprovalPanel` (approvers, approve / reject, ask again). |
| `src/components/insights/` | The Summary's widgets, one file each (`registry` lazy-loads them; `lib/widgets` lists them), `useReleaseHealth` / `ReleaseOutlook` (one release's judgement, shared by the release widget and the release page), `WidgetFrame` (card, loads only near the screen, skeleton, error boundary), `useWidgetQuery` (per-widget load and error; a session cache keyed by project and parameters, shared requests deduped; `invalidateWidgets` after issue changes), `data` (shared narrow queries: recent finished work, status moves, open blockers, finished work for people), `parts` / `helpers` (verdict chip, period picker, links), `CustomizeDialog` (project admins). |
| `src/components/notes/` | `NotesBoard` (list, search, filters; pinned first; an Archived view; scoped to pinned ones or not: the notes page, the dashboard), the note dialog (saves itself after a pause and on close; pin; unlink a meeting; archive, then restore or delete), `MeetingNote` (a meeting's one note, autosaved), the labels manager. |
| `src/auth/` | `AuthProvider` — session, profile binding, `isAdmin`. |
| `src/workspace/` | `WorkspaceProvider` (directory, types, projects, statuses, memberships, current and upcoming cycles), `workspaceRead` (runs `cycles_sync_all` before reading them) (its reads; on a restored session started beside `bind_profile`, kept only if read as a bound profile), `notifications` (`NotificationsProvider`), `useProjectMeta` (per-project members, fields, cycles (after `cycles_sync`), board columns, workflow moves, releases; shared cache), `useGoogleCalendar` (your own Google Calendar for a range, optionally off; connect only, no disconnect), `issueEvents` (issue-changed bus), `itemEvents` (todo / note / view-changed bus), `usePinnedViews` (your pinned saved filters; `setPinned`). |
| `src/lib/` | Pure rules and the Supabase client (see §6). |
| `supabase/migrations/` | Ordered, timestamped changes, applied by `supabase db push`. |
| `supabase/schema.sql` | The **whole current database** in one file. Kept in step with the migrations. |
| `supabase/functions/` | Edge Functions: `google-calendar`, `notify-chat`, `feedback` (bug reports and suggestions to Google Chat; `message.ts` is pure and read by the browser tests), `link-preview` (a linked page's title and icon; `page.ts` is pure, `preview.ts` reads over a `Network` handed in; both read by the browser tests), `calendar-sync`, `github` (GitHub's webhook; `parse.ts` is pure, `record.ts` writes over a minimal `Db`; both read by the browser tests, `record` on the mock), `push-send` (Web Push; `webpush.ts` and `message.ts` are pure and read by the browser tests), `api` (ChatGPT, Claude, scripts, the Playwright reporter and CI, as MCP and as plain HTTP: `session.ts` who is calling, by OAuth session or API token; `tools.ts` every tool with its scope and arguments; `ops.ts` runs one by name; `work.ts` projects, issues, releases, cycles, filters and `personal.ts` todos and notes, all in the person's own session under RLS; `tests.ts` the test tools, service role; `directory.ts` names to ids; `filter.ts` a mirror of `applyFilter`, compared by the tests; `markdown.ts` both ways; `base.ts` the minimal `Db`; all but `index.ts` read by the browser tests on the mock); `_shared/google.ts`, `_shared/jwt.ts`. |
| `scripts/` | `check-schema.sh`, `test-sql.sh` (both stub Supabase's auth and storage), `pg-sandbox.sh` (throwaway Postgres), `vapid-keys.mjs`. |
| `test/` | Browser tests (jsdom + in-memory Supabase mock) and `test/sql/` (database tests). |
| `.github/workflows/deploy.yml` | Lint, typecheck, tests, SQL tests, schema check, build, deploy. |

## 4. Routes and pages

- No session → `Login` (Google only). An app asking to be connected shows `Authorize` next, instead of the app. After binding, everything sits inside
  `WorkspaceProvider` and `Layout`.
- `/dashboard` (Home, landing; on a phone `?date=`), `/work` (`?tab=activity`), `/issues` (filter, `sort`, `group`, `columns` in the URL; `saved=<id>` the saved filter open), `/calendar`
  (`?view=day|week&date=`, or `?month=`; week by default), `/todos` (`?list=inbox|today|tomorrow|week|<list id>`), `/notes` (`?q=&label=&color=&project=&archived=1`; `?note=ID` opens one),
  `/browse/:key` — everyone. `/projects` redirects to `/work`.
- `/projects/:key` → Summary; `/worklog` (old `/backlog` redirects), `/board`,
  `/cycles` (the current cycle; `?cycle=<number>` another, from the bar's select; `?view=list|board`, else as remembered per browser), `/timeline` (`?zoom=weeks|quarters`), `/calendar` (as `/calendar`), `/issues` (redirects to
  `/issues?projects=<id>`), `/tests` (`?q=&type=&level=&status=&area=&for=ISSUE-KEY&group=type|level|area|issue`; `for`, since `?issue=` opens the issue; `?view=runs` the runs), `/development` (`?q=&repo=&author=`), `/releases` (`?status=released|archived`), `/releases/:releaseId`,
  `/docs`, `/settings` (`?tab=`; project admins,
  others redirected). The board, cycles and worklog take `?q=&people=&flagged=yes&parent=&owner=&assignee=&status=&type=&labels=` and any added field (`priority=`, `due=`, `cf.<id>=`…) and `saved=<id>` (the project's saved filter applied), the board and
  cycles `&group=owner|epic&subtasks=yes` too: what a page shows goes in its address, through `components/useAddress`. A tab whose feature is off redirects to Summary (`lib/projectFeatures`).
  `/reports` redirects to Summary, `/notes` to `/notes?project=<id>`. A project RLS hides reads as "no project you can see".
- `/admin` (→ `/admin/people`), `/admin/issue-types`, `/admin/workspace` — workspace admins,
  under `AdminLayout`; gated by not registering the routes in `src/App.tsx`;
  reached from the header's Admin button (admins only).
- `?issue=KEY` on any route opens the issue (`IssueDialog`, lazy, in
  `Layout`): a dialog or a non-modal right-hand side panel, as the person
  chose from the issue (`profiles.issue_view`); a phone is always full
  screen. The create dialog is opened through `useLayout().openCreate(defaults)`.
- `?help=home`, `?help=<guide>` or `?help=<guide>.<section>` on any route opens
  the Help Center (`HelpDialog`, lazy, in `Layout`), from Help at the
  navigation's foot or search; build the address with `withHelp`.
- The account menu opens **Notifications** (`NotificationSettings`, lazy).
  `Layout` also follows a tapped device notification (the worker's `open`
  message): an issue opens over the current page, as from the bell.
- `Layout` owns the shortcuts: Cmd/Ctrl+S opens search, Cmd/Ctrl+K (like the
  Create button) opens the Create chooser (both lazy); `openCreate` skips it
  for an issue with defaults. Search reads issues per keystroke (guides are in the build) and your todos, notes
  and the calendar once per opening.
- Unknown paths redirect to `/dashboard`.

## 5. Shared state

| Provider / module | Supplies | Scope |
|---|---|---|
| `AuthProvider` | `loading`, `profile`, `error`, `isAdmin`, `signIn`, `signOut`, `refreshProfile`; `useMe()` | Whole app |
| `WorkspaceProvider` | profiles, issue types, visible projects + statuses, my memberships, current and upcoming cycles, lookups, `roleOf`, `reload` | Signed in |
| `useProjectMeta(projectId)` | members, fields, cycles, board columns, workflow moves, releases; `invalidateProjectMeta` after writes | Per project, cached |
| `issueEvents` | `emitIssueChange` / `useIssueChanges`: pages reload after the dialogs write | Signed in |
| `itemEvents` | `emitItemChange` / `useItemChanges` (todo, note, view): pages reload after Create, a meeting's note or a calendar todo writes; the navigation after a pin | Signed in |
| `usePinnedViews` | your pinned saved filters (unreadable ones dropped); `setPinned` | Layout, Issues page |
| `NotificationsProvider` | `useNotifications()`: your latest notifications, each bell tab's read on its own (Realtime, a push arriving, back to the front), unread count + app-icon badge, `markRead` / `markIssueRead` (the issue view, on open) / `markListRead` (a todo list, on open) / `markAllRead` and `clearRead` (one tab); no-ops outside a provider | Signed in |
| `projectContext` | `useProject()` → project and your role | Project pages |
| `layoutContext` | `useLayout().openCreate` | Inside `Layout` |

- Other people's changes arrive by Supabase Realtime on the board
  (`issues`), the test sheet (`test_cases`), the Todos page (`todos`,
  `todo_lists`) and the bell (`notifications`).

## 6. Modules (`src/lib/`)

- `supabase.ts` — the shared client (PKCE, hash free for the router).
- `types.ts` — row shapes. Update with any column change.
- `constants.ts` — company, labels and colours for every enum, date and number
  formatting (plain dates as local `YYYY-MM-DD`), `errorMessage` (Postgres codes
  to words).
- `permissions.ts` — `roleIn` (mirror of `role_in_project`), `can.*`,
  `assignable`, `canApprove`.
- `issues.ts` — select column lists, the client write shape, key parsing, ranks
  (`rankBetween` / `rankForIndex`; null → rerank), level and category helpers,
  label normalising, work that waits with no status (`isWaiting`, `statusLabel`;
  show a status through `IssueBits`' `IssueStatus`), ages in days (`issueAge`, `statusAge`: open
  work only; shown by `IssueBits`' `IssueAges` / `AgeMark`), who is on an issue
  (`peopleOn`; `ownedOrAssigned`, the query for "my issues"; shown by
  `IssueBits`' `IssuePeople`), history in words (`HISTORY_FIELD_LABELS`,
  `historyValue`, `activityLine`).
- `filters.ts` — the filter model with its sort, group and columns, URL /
  saved-filter forms (custom fields as `cf.<id>`), `viewSearch` (a pinned
  view's normalised address), date, number and age ranges, `applyFilter`
  (PostgREST query), CSV.
- `issueList.ts` — the Issues page's columns, a value in words, grouping
  (`groupIssues`), what a filter keeps when its projects change (`withProjects`).
- `fields.ts` — which custom fields apply to a type, required checks.
- `reports.ts` — history replay (`stateAt`), burndown, velocity, cycle report,
  created vs resolved, cumulative flow.
- `insights.ts` — the Summary's judgements and every threshold they use:
  work items, cycle time, throughput, Monte Carlo release forecast (seeded),
  release / cycle / epic verdicts, time in status, on time, people and
  leaderboard, needs attention.
- `widgets.ts` — the Summary's widgets (features needed, e.g. Cycles; width),
  the defaults, a project's layout and saving it.
- `projectFeatures.ts` — the features a project can turn off, `featureOn`,
  tab paths and links.
- `workflow.ts` — the workflow's moves: `canMove` (mirror of
  `issues_guard`), the statuses allowed from one, what must happen before closing (`closingNeeds`), and the builder's helpers
  (every move, what nothing reaches or leaves, the save shape).
- `cycles.ts` — current / upcoming / past cycles, days left, where an issue
  may go (`placeTargets`, `placePatch`, `placeName`), whether it needs an owner first (`needsOwner`), the board's columns
  with their statuses (`boardColumns`) and the status a dropped card takes.
- `paging.ts` — `fetchAll` / `fetchByIds`: every row past PostgREST's
  1000-row cap, ids chunked for `in` filters.
- `releases.ts` — progress, days left (`releaseCountdown`, on the issue's
  Release field), what that field offers (`releaseChoices`), the notes' draft from done issues and the written notes as
  text and HTML, approval state (`releaseApproval`: cleared, locked; mirrors
  `release_cleared` / `release_approved`).
- `drafts.ts` — unsaved text kept in the browser per person (an issue's
  description until saved or cancelled).
- `boardFilter.ts` — what narrows the board, a cycle and the worklog: the Filter button's fields (parent, owner,
  assignee, status, type, labels, and those a person may add, custom ones too; add one here), matching (`viewMatcher`), and their address (`boardViewFromParams` / `ToParams`); a project's saved filters (`fieldsToQuery` / `FromQuery`, `sameFields`: the Filter button's fields only, never the search, avatars, Flagged or grouping).
- `worklog.ts` — an epic's progress, the Epics panel's drop ids, selecting rows
  (`nextSelection`) and ranks for moving several together (`blockRanks`).
- `timeline.ts` — the epic timeline: rows (an epic's own dates, or borrowed
  from its issues), the window of months drawn, placing a bar, dragging one.
- `devLinks.ts` — an issue's GitHub links in order, the one pull request a card shows (`leadingPull`), the Development tab's entries, filter and sections.
- `testCases.ts` — the sheet's columns, cell text and parsing (values matched
  to the project's lists, areas, statuses, issue refs), TSV in and out, header
  rows recognised by name, the filter (URL form), counts, grouping
  (`groupTestCases`), runs' counts / duration / runner, script labels.
- `connect.ts` — an app asking to be connected: its request taken from the
  address and kept for the tab, where its answer goes (`destination`), back to it.
- `api.ts` — the `api` function's and connector's address, the `.mcp.json` and shell lines shown
  with a new token, token scope and expiry choices.
- `calendar.ts` — month grid, week days, the day timeline's blocks (`timedBlocks`), issues dated in a range
  (`datedWithin`), merging meetings / epics / issues / releases / todos (`calendarItems`), the meeting now
  (`currentMeeting`), a meeting's day and when.
- `attachments.ts` — issue files in Storage: upload then record (optionally for a comment), remove, blobs for thumbnails and the viewer (`previewKind`), download, open by signed URL, safe storage names.
- `googleDocs.ts` — Google link kinds, preview URLs, Google's "new file" pages (`NEW_DOC_URL`).
- `googleCalendar.ts` — connecting your Google Calendar (extra OAuth consent),
  handing the grant over after the redirect, calls to `google-calendar`.
- `richText.ts` — DOMPurify allow-list (mention spans, tables), mention ids, styles.
- `projects.ts` — project key format and suggestion.
- `search.ts` — search matching and order (todos, notes; a few per group), the issue picker's match (`titlePatterns`: any part of a title),
  the Cmd/Ctrl shortcut test and label, a page's one-letter shortcut
  (`isPlainKey`: not while typing or in a dialog or menu), Esc for an editor inside a dialog (`escapeTo`).
- `notifications.ts` — what a notification says (`notificationSentence`, a
  comment's `excerpt`), the bell tab a kind goes in (`notificationTab`), unread and badge counts. Wording mirrored in
  `push-send/message.ts`.
- `push.ts` — whether this device can have device notifications
  (`pushStatus`: on / off / blocked / install-first on iOS tabs / unsupported /
  unconfigured; "on" needs the server's confirmation), what the bell offers
  (`pushPrompt`, incl. *stopped*), VAPID key and subscription shapes, device
  labels. The browser calls are in `src/pwa.ts`.
- `webLinks.ts` — an issue's web links: reading a typed address, what a link is called, asking `link-preview`.
- `feedback.ts` — sending a bug report or suggestion through `feedback`.
- `help.ts` — the Help Center's topics, reading a guide into sections, its address (`withHelp`, `helpHref`), links inside the app, search and snippets.
- `install.ts` — the device and browser (`detectDevice`), running installed
  or in a tab (`isStandalone`), the install steps for each (`installGuide`).
- `todos.ts` — the todo views (Inbox, a list, Today / Tomorrow / This week:
  `inView`, `groupOpen`, `weekEnd`), what's for you (`isForMe`: not assigned
  to someone else; the smart views, Home and calendars), who is on a list, due-day
  words and quick picks, list colours, which smart views show (localStorage).
- `notes.ts` — note colours, the notes filter (URL form) and `matchesNote`
  (notes are filtered client-side: a person loads only their own), pinned-first order, meeting labels.

## 7. Data model (conceptual)

Full detail in `supabase/schema.sql`.

- `profiles` — who may sign in; `app_role` admin / member; `active`; bound by
  email. Everyone signed in reads all; admins write; you may rename yourself;
  `issue_view` (dialog or side panel) only its owner sets (`profiles_guard`).
- `projects` (+ `project_members` with `project_role`) — key immutable,
  `issue_counter`, visibility, lead, colour, archived;
  `disabled_features` (checked: known names; `project_create` starts with all) and
  `summary_widgets` (keys' shape only; null = the default), both
  project admins'; `cycle_weeks` (1–8; a change re-dates the upcoming cycle);
  `restricted_workflow` (only by `project_workflow_save`). Off only hides: data and access are unchanged.
  `test_counter` and the test lists (types, levels, environments; admins
  edit, `clean_list` tidies).
- `project_statuses` — a project's workflow (position, category, `column_id`:
  its board column or none; a new status gets a column of its own).
- `status_transitions` — a workflow's allowed moves (from status, to
- `project_labels` — the labels a project's issues have had (`issues.labels` stays
  the source), for the Labels field's suggestions; added only by saving an issue
  (`issues_remember_labels`), deleted only by a project admin (Settings' Data,
  from `unused_labels`) and only when on no issue (`project_labels_guard`).
  status), kept while open, obeyed while restricted; read by whoever sees
  the project, written only by `project_workflow_save`; go with a status.
- `board_columns` — a project's board (and cycles') columns: name, position,
  WIP limit; project admins write.
- `issue_types` — workspace-wide; `level` epic / standard / subtask.
- `fields` — a project's custom fields; values in `issues.custom` keyed by id.
- `project_integrations` / `workspace_settings` — Chat webhooks and wanted events.
- `cycles` — `number`, name (default `Cycle N`), goal, dates, state upcoming
  → current → past (one current, one upcoming per project), written by
  `cycles_sync`; managers rename; a past one is locked. `cycle_issues` —
  what a cycle started with and finished.
- `releases` — unreleased / released / archived; `released_at` stamped;
  `release_date` required; `notes` (rich text, public one day) beside the
  internal `description`; managers and admins write them.
  `release_approvers` — per release, who approves and their decision
  (pending / approved / rejected, with a comment); managers add and remove
  (not once decided), decisions only via RPC.
- `issues` — the issue; `key`, `rank`, `custom`, `search` (tsvector),
  `assignee_id` (the **Owner** everywhere shown; the column, and the
  `assignees` filter / `assignee` group / column key, keep their names for the
  previous build and saved filters) and `coassignee_ids` (the **Assignees**;
  `coassignees`, and `involved` filters by either),
  `story_points` (called **Effort** everywhere shown; the column, the
  `points` filter / group / column key and `cycle_issues.points_at_*` keep
  their names for the previous build and saved filters),
  `epic_id` (a computed column, a function: its epic, through a sub-task's parent); `place`
  (triage / worklog / board / cycle) and `cycle_id` (set iff in a cycle);
  `flag_reason` (null: not flagged; `flagged_by` / `flagged_at` stamped);
  `active_since` / `status_since` (its ages; stamped, never client-writable);
  `issue_events` — field-by-field history (names copied in; a custom field's as `custom:<its name>`, read by `historyLabel`);
  `issue_links`, `issue_watchers`, `comments` (`parent_id`: the comment a
  reply is under, never itself a reply; deleting that one leaves its replies
  as comments), `comment_reactions` (thumbs
  up / down, one per person per comment; anyone who reads the issue; only
  yours changed or removed; `comment_reactions_guard` stamps who and the
  issue; notifies nobody; goes with the comment), `attachments` (an object
  in the private `attachments` storage bucket at `<issue id>/…`, then a row
  naming it; `attachments_guard` stamps the uploader, takes size and type
  from the object, keeps a comment's files to your own comment; removed by
  its uploader or a manager, row first, then the object, which storage
  lets go only once no row names it; old rows keep a Google Drive link
  instead; a file added with a comment names it, on the same issue; kept
  if the comment goes), `documents` (links to Google files only);
  `issue_web_links` — any page's address on an issue, an optional title and the site's
  icon as a small `data:` image (never a remote address: the CSP and people's privacy);
  whoever edits the issue adds and changes them, who added one or a manager removes it;
  `issue_dev_links` — GitHub branches, commits and pull requests naming the
  issue's key (a pull request's own `branch` too); read through `can_view_issue`, written only by `github`.
- `test_cases` — a project's end-to-end cases (`KEY-T<n>`), optionally an
  issue (kept if it goes), `rank`, the latest result copied in (`last_*`);
  `test_results` — status, reason, environment, `source` (manual, or
  automated through `api`), recorder, and for a run's: duration, error,
  artifact link, attempts, flaky. Whoever edits the project writes, viewers
  read (`can_view_project` / `can_edit_project`). A case also has
  `updated_by`, its script link (`script_*`, `automated_at`) and a
  transient `change_reason`; `test_case_events` is its history (field,
  from / to, actor, app or api, reason; by trigger). `test_runs` — a run
  (`KEY-R<n>`) on one environment, `local` (someone's) or `cloud`, repo /
  branch / commit / CI link, counts by trigger; only `api` writes,
  managers delete. `api_tokens` — a person's (optionally one project) or a
  project's CI token (its admins'); hash, prefix, scopes, expiry, revoked.
- `calendar_connections` — per person, service role only,
  dropped on deactivation; `todo_lists` — its owner's, and the
  `shared_with` people's, who read it, work on all its todos (move and
  delete them too) and add people (not admins); only the owner renames or
  deletes it, or takes people off; `todos` — on one list
  for everybody (`list_id`), or in its owner's Inbox (no row);
  `assignee_id` only someone on its list; `todos_guard` stamps the owner
  (whoever added it, always on its list: else it becomes the mover's or the
  list owner's), ties only to visible issues / projects (an issue's todo takes the
  issue's project); `todo_lists_people_changed` unassigns whoever is off a
  list and tells whoever is new, `todos_tell_assignee` whoever is assigned
  (both through `notify_todo_people`); a deleted list's todos go to their owners' Inboxes. Kept only for the
  previous build, to be dropped: `todos.shared_with`, `todo_places`,
  `todo_move`, `todo_leave`; `saved_filters` —
  the list as saved (`query`: filter, sort, group, columns); `visibility`
  private / people (`shared_with`) / projects (`project_ids`, taken from the
  query by `saved_filters_stamp`; `can_view_project` on any one of them);
  `shared` is only for the previous build;
  `saved_filter_pins` — per person, a filter they can read pinned to the
  navigation (stamped to the caller; private; goes with the filter);
  `project_filters` — filters saved from a project's Worklog, Board and
  Cycles (`query`: the Filter button's fields, read by `lib/boardFilter`); `shared`
  with whoever sees the project (sharing takes edit access; managers change
  and delete those too) or its creator's alone, from admins as well;
  `watched_activity()` — RPC, security invoker: per watched issue its
  latest change or comment (Work's Recent activity);
  `notes` + `note_labels` — private to the owner even from admins; `notes_guard`
  stamps the owner, keeps only own labels and visible projects, and moves
  `updated_at` only on title / text, stamps `archived_at` (and unpins);
  `pinned`; deleted only once archived (the delete policy); a meeting link is a Google event
  id (one note per person per meeting) with its title and day copied in;
  `notifications` — per recipient, only `read_at` writable; about an issue, or
  a todo list / todo (`list_id`, `todo_id`); kinds include `test`; `push_subscriptions` — a person's devices (endpoint, keys, label),
  read and removed by their owner (never the keys), dropped on deactivation.

## 8. How things connect

- Sign-in: Google OAuth (PKCE) → `bind_profile`; a session restored from
  the device also starts the workspace read beside it (`workspaceRead`) →
  `WorkspaceProvider` takes that read if it was read as a bound profile, or
  reads now (a fresh sign-in, which may be binding for the first time).
- Issue write → `issues_guard` → row → `issues_after_write` → history, watchers,
  notifications, `chat_notify` → pg_net → `notify-chat` → project webhook
  (threadKey = issue key).
- Bug report or suggestion: `FeedbackDialog` → `feedback` function (the
  person's session; who they are read from their profile, never the request)
  → the Chat space in its `FEEDBACK_CHAT_WEBHOOK_URL` secret. Waited for, so
  a failure is shown; nothing is stored.
- Web link: the address typed → `link-preview` (the person's session; public
  web names only, checked at every redirect, since the address is anybody's) →
  title suggested, icon as data → `issue_web_links` row, written by the browser.
- Comment → `comments_after_write` → watchers, mentions, Chat.
- Cycles: loading the workspace (`cycles_sync_all`) or a project's meta
  (`cycles_sync`) → an ended cycle closes (snapshot, open work rolled into
  the next, which becomes current), a new upcoming one is made (company
  day, Asia/Karachi) → `chat_notify` cycle_started / cycle_completed. No
  cron: time's changes happen when someone next looks.
- Notification row → `notifications_push` (statement trigger) → pg_net →
  `push-send` (ids only; reads the rest, encrypts per device, VAPID; deletes
  devices the push service reports gone) → the worker shows it, badges the
  icon, tells open windows (the bell reloads) → a tap focuses the app and
  opens the issue, or opens a window. Opening an issue marks its
  notifications read.
- Your Google Calendar: Google sign-in asks the read-only calendar scope offline
  (`CALENDAR_SIGN_IN`; the calendar's and dashboard's Connect is the fallback) → back in `AuthProvider` (`takeCalendarGrant`) → next read
  hands the refresh token to `google-calendar` (`connect`: must be your own
  account, from Google's tokeninfo) → `events` reads your primary calendar (guests, organiser,
  plain-text description) → laid out by `calendarItems` (calendars, dashboard). Never stored, never
  shared. A meeting's dialog or the dashboard's Now panel → `MeetingNote` → a `notes` row keyed by
  the meeting's id.
- Release write → `releases_after_write` → pg_net → `calendar-sync` → the company
  Google Calendar (event ids derived from row ids) → writes back `google_event_id`
  (which doesn't re-trigger). `calendar-sync` also removes copies of the retired app events.
- Connected app: ChatGPT / Claude → `api` (401 naming
  `oauth-protected-resource`) → Supabase Auth's OAuth server → the app's own
  page with `?authorization_id=` (`takeAuthorization`, kept through Google
  sign-in) → `pages/Authorize` → allow → a session with `client_id` → `api`
  → tools on the person's own client (RLS, triggers, history in their name).
  Disconnect: `ApiTokens`, `auth.oauth.revokeGrant`.
- API token for everything → `api` → `api_token_use` → a two-minute session
  of its person signed with `API_JWT_KEY` → the same tools.
- QA tools: Claude Code (MCP), the Playwright reporter or CI → `api`
  (Bearer API token, no JWT) → `api_token_use` (hash, expiry, revoked, owner
  active) → `api_token_role` per project → service-role writes naming the token's
  person → the usual triggers (lists, reasons, numbering, history, latest
  result, run counts) → the sheet live by Realtime (`test_cases`).
- GitHub: organisation webhook → `github` function (HMAC signature, no JWT)
  → keys found in branch names, commit messages, PR titles → upserts
  `issue_dev_links` for keys that are issues (a pull request that stops
  naming an issue loses that link) → issue view's Development, the cards,
  the project's Development tab.
- Attachment: browser → Supabase Storage (`attachments` bucket; storage
  policies through `can_view_issue` / `can_edit_issue` on the path's issue)
  → `attachments` row (`attachments_guard`) → images previewed by download,
  files opened by a short-lived signed URL (`lib/attachments`). A comment's
  files upload after the comment is inserted. No Google Drive anywhere:
  docs are pasted links, New opens Google's own create page.
- Pages talk to Supabase directly and turn Postgres errors into words via
  `errorMessage`.

## 9. Working in the repo

- **yarn** (v1) only. CI runs `yarn install --frozen-lockfile`.
- `yarn dev` · `yarn lint` (warnings fail) · `yarn typecheck` (app, tests,
  functions) · `yarn test` · `yarn test:sql` · `yarn check:schema` · `yarn build`.
- Browser tests (`test/`): scripts run by `vite-node` in jsdom with `TZ` pinned
  west of UTC; `test/mockSupabase.ts` replaces the client (fixtures, real
  filtering incl. `or` / `range` / `textSearch`, writes that stick, a few
  trigger mirrors, project visibility on select, recorded calls, `failNext`,
  `functions.invoke`, `storage` (the attachments bucket, `storedObjects`), channels). It does **not** enforce RLS — `test/sql/` does.
  Router navigations are transitions: `settle` (so `click`, `choose`) waits until
  the address asked for is shown; for anything later wait for the effect
  (`waitFor`), not a fixed delay. `mountApp` (`test/app.tsx`) loads every lazy page first; a
  new lazy page goes in `preloadAllPages`, any other lazy part in its `parts`.
  It mounts with animations off (a closing menu would still be in the page).
  CI is slow: wait for what a check needs, never for a time to pass.
- SQL tests (`test/sql/`): each file runs on a fresh copy of `_fixtures.sql`;
  `t.login(name)` acts as that person under `authenticated`; assertions in
  `_helpers.sql`. Vault and pg_net are stubbed (`net.calls` records calls).
- Env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, optional
  `VITE_VAPID_PUBLIC_KEY` (device notifications; `yarn vapid-keys` makes the
  pair) (`.env.example`); function secrets and Vault secrets in `README.md`.
  The browser tests build with a VAPID key; jsdom has no Web Push, so only
  `test/push.test.tsx`, which installs a fake one, sees device notifications.

## 10. Changing the database

Every schema change is **three edits in the same change**:

1. A **new migration** in `supabase/migrations/`, `YYYYMMDDHHMMSS_<what>.sql`,
   opening with a comment that says what changes and why. Never edit a shipped
   migration. It must keep the **previous build** working: the installed app
   opens from its stored build until someone takes the update. Add first;
   drop or rename what the old build reads in a later change.
2. The **same end state folded into `supabase/schema.sql`**, as if it had always
   been that way. One-off data moves stay in the migration only.
3. `src/lib/types.ts` for any column change.

Then `yarn check:schema` and `yarn test:sql` must pass (say so if Postgres isn't
available). Add SQL tests for any new rule, and mock support plus browser tests
for anything the app calls.

Per migration: grants for new columns, RLS on new tables (`revoke all … from
anon, authenticated` first), `set search_path = ''` and schema-qualified names
in functions, `revoke execute … from public, anon, authenticated` on new
functions, then grant back only what clients call.

---

## 11. Keeping the docs current

**`CLAUDE.md`, `README.md`, `supabase/schema.sql` and the tests ship in the
same change as the code they describe.** Before calling a change done:
`yarn lint`, `yarn typecheck`, `yarn test`, and for a database change
`yarn test:sql` and `yarn check:schema`.

Update **`README.md`** when a change alters anything a person using, setting
up or deploying the app would notice.

Update **`CLAUDE.md`** when a change adds, removes or renames a route, page,
provider, lib module or shared component; changes the role matrix or where a
rule is enforced; reshapes a table, function or Edge Function; changes build,
check or deploy commands or env vars; or changes how modules connect. Keep it
pointers, not prose; never paste code, signatures or column lists here.
