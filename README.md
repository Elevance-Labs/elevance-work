# Elevance Work

The in-house work tracker for Elevance Labs: projects, issues (triage, a
worklog, a board and cycles), releases, reports, a calendar, and personal todos and notes, connected
to our Google Workspace (links to Google Docs, Calendar for your meetings
and the company's release dates, Chat for notifications). It replaces our Jira Software (free
tier) and sits beside **Elevance Support** (`el-support`) and **Elevance
People** (`el-people`), on the same stack.

- **Front end**: React 19, Vite, MUI, TypeScript. A static single-page app,
  deployed to GitHub Pages.
- **Back end**: Supabase: Postgres with row-level security, Auth (Google
  sign-in), Realtime, and three Edge Functions that talk to Google.

---

## What's in it

| Area | What it does |
|---|---|
| **Projects** | Every project has **Triage** and a **Worklog**; planned work goes on to a **Board**, into **Cycles**, or both. A new project starts with **every feature off** (the create dialog can turn on the Board and Cycles; the rest in *Settings → Features*). Each has a key (`WEB`), so issues are `WEB-1`, `WEB-2`…; the project's header shows only its name. Private (members only) or open (everyone can read and comment). |
| **Issues** | Types by level: **epic** › **standard** (story, task, bug…) › **sub-task**. Status, **owner** (one person, answerable for it), **assignees** (whoever else works on it: any number, never the owner; made the owner, an assignee leaves the list), reporter, priority, effort, labels, start and due dates, place (Triage, Worklog, Board or a cycle), release, parent, and the project's **custom fields** (text, number, date, choice, multi-choice, person, link, checkbox; optionally required, optionally per type). The **Release** field offers the open releases; *Show past releases* lists the released ones, the latest first. An epic or a linked issue is found by its key or by any part of its title. **Flag** an issue that is held up, with a reason (the flag beside the issue's title, or a board or worklog card's menu), as in Jira: it is tinted amber and marked with a red flag wherever it is listed (board, cycles, worklog, the Issues list’s Flag column, Home, Work, timeline, calendar, search), the flag beside its title lights up (click it for the reason, who flagged it and when, to edit the reason or remove the flag), each change is posted as a comment by whoever made it, and it leads the Summary's *Needs attention*. Under its status an open issue shows how old it is, in calendar days: how long it has had **this status** (or waited in Triage or the Worklog), and its **age** since it came to the Board or into a cycle that had begun (rolling into the next cycle doesn't start it again; being sent back to Triage or the Worklog does, once it's planned again). Board cards, worklog and cycle rows show the days in the status beside a small clock, both on hover. Done work has no age. |
| **Issue view** | Opens over any page (`?issue=WEB-12`, shareable) or as its own page (`/browse/WEB-12`), as wide as the window. Edit any field in place (the type from its icon and the epic or parent from the breadcrumb, as in Jira), rich-text description (with tables), sub-tasks, an epic's issues, links (blocks / relates / duplicates / clones), **Development** (a card under the fields: the GitHub pull requests, branches and commits that name the issue; folded while there are none; until there is a pull request, a button copies the issue's key and, opened, it shows where to put it), its **test cases** and their results, attachments (images, text, Markdown, CSV and PDF open in a **viewer**; every file can be downloaded), **web links** (paste any page's address: its title is suggested, yours to change or leave out, and the site's icon shown beside it; a page behind a sign-in or that can't be reached gives no title, and the link can be added all the same), Google Docs, **todos** (yours and your shared lists', tied to the issue; add one there), comments (the five latest; **Show more comments** brings ten older ones at a time, each with its replies) with **@mentions**, tables and files, each saying how long ago it was posted or, after a day, its date and time (small icons under it: **reply** to one and it sits under it, one level deep: a reply to a reply joins the same thread; edit or delete one within **15 minutes** of posting it, after which only an admin can; give one a **thumbs up or down**: one each, the other switches, the same again takes it back; hover for who; nobody is notified), full history (custom fields too), watch / unwatch. Sections with nothing in them stay out of the way: a row of buttons under the title (**Add sub-task** or **Add issue**, **Link issue**, **Attach**, **Add link**, **Add doc**, **Add todo**) opens one ready to add to, as in Jira. A description you were typing but didn't save is kept in your browser: open the description again and it's there, until you **Save** or **Cancel**; A long description or comment is cut short, fading out above **Show full description** / **Show full comment** (then **Show less**); clicking a description's text edits it all the same. **Esc** leaves the editor (keeping it) and the next Esc closes the issue. The **Release** field says how many days the release has left (or how late it is). On a computer, the window icon in the issue's header chooses whether issues open as a **dialog** or a **side panel** on the right that leaves the page usable (open another issue and it takes its place; click anywhere else or press Esc to close it, as with the dialog); either way the page behind is lightly dimmed and blurred, still readable. The choice is saved on your profile. On a phone an issue is always full screen, one column in reading order (key and actions in a bar that stays put, then the title, those buttons, status, description, what's attached and the other fields), with **Comments** and **History** as tabs pinned to the foot: tap one to slide it up over the issue, tap it again or the floating button to fold it away. On a desktop the dialog, the side panel and the page all show the issue with its fields beside it, each scrolling on its own (the **Status** field is filled with its status's colour); the bar on top (the breadcrumb and the actions) always stays in view; **Labels** suggests the project's own as you type, and makes a new one from whatever else you type; on a tablet they are one column too (the side panel with the pinned tabs). |
| **Board** | What admins and managers pushed here from the worklog, in the board's own **columns**: each column holds one or more statuses (*Settings → Board*: add, rename, drag into order, a WIP limit each; a status in no column stays off the board, and the board says how many issues that hides). Click a card to open it. Drag and drop (mouse, touch, keyboard) or each card's *Move to* menu (a column holding several statuses names each), quick filters (words, *Flagged*, and Jira's row of avatars: you first, everyone with work on it, *No owner* last when something has none, a +N menu past the first few; pick several; a person's keeps what they own and what they're assigned to), a **Filter** button beside them (parent, owner, assignee, status, type and labels: fields on the left, the chosen one's options on the right; any of a field's values, every field in use; an epic keeps its issues' sub-tasks too; the button shows how many fields are in use; **Add field** adds others: priority, reporter, release, effort, dates (due, start, created, updated, resolved), ages and the project's custom fields; which ones you added is remembered on this device, and their crosses remove them), **saved filters** (the **Saved** button beside it: one set per project, for the Board, the cycles and the worklog alike; *Save as a new filter…* names what **Filter** is set to now, one click applies it, and one you change can be saved or undone; a filter is shared with everyone on the project or kept to yourself; whoever saved it renames, shares, changes or deletes it, and admins and managers a shared one; viewers save their own; it holds the **Filter** button's fields only: the search, the avatars, *Flagged* and the grouping stay as you have them), swimlanes by owner or epic (never by assignee), each card showing its owner's avatar with its assignees' smaller beside it, live updates as others move cards. **Sub-tasks** stay within their issue's card: its foot shows how many are done of how many (all of them, whenever they were finished) and opens to list them, each with its status to change there; a filter that a sub-task passes keeps its issue, opened. The sub-tasks button beside *Group by* opens or folds them all. They are never cards of their own: an open one whose issue has dropped off the board (or is in an earlier cycle) keeps that issue there to hold it. Columns and limits count the cards shown. The filters, search, grouping and whether all sub-tasks are open are **in the address**, so a link or bookmark opens the same board (so too the cycles' list or board, the worklog's filters, the releases' tab and the timeline's scale). Everything open, plus the last two weeks' done. Admins and managers can send a card elsewhere from its menu (back to the worklog, into a cycle). |
| **Cycles** | Linear-style time boxes: back to back, each as long as the project says (1–8 weeks, *Settings → Features*; a new length starts with the upcoming cycle). Nobody creates one: the first starts on the Monday of the week Cycles are turned on, each ends at the company's midnight after its last day, the next begins at once, and **open work rolls into the next cycle** (finished work stays in the one it was done in). The bar shows the cycle in view (the **current** one at first) with its dates, days left, goal and progress (a bar of its issues, sub-tasks counting as part of theirs: done in green, in progress in blue, to do in gray); the **Cycle** select on its right opens the **upcoming** one being planned or a **past** one. Its issues show as a **list** grouped by status (or by owner or epic) or on the **board** in its columns: the switch beside *Group by*, remembered on this device, with the Board's filters, saved ones too, which stay when you open another cycle, and its sub-tasks: in the list, a count on the issue's row that opens them under it. Admins and managers push work in from the worklog and can name a cycle and set its goal. Reopening an issue from a past cycle sends it back to the worklog. |
| **Timeline** | A project's epics against the calendar: a bar from each epic's start to its due date, shaded by how much of it is done, with its issues underneath on request and the project's cycles and releases marked along the top (each release by name, from its start to its date, with a line down the timeline on its day; click one to open it). A project with releases but no epics still gets a timeline. Weeks, months or quarters. People who can edit **drag a bar to move it, or an end to change one date** (or use the arrow keys: Shift for the due date, Alt for the start). An epic with no dates of its own borrows the stretch its issues cover, drawn dashed, until it is dragged. On a phone it is a read-only list, releases first. |
| **Worklog** | Lists in rank order. **Triage**: what's been proposed; what a member adds lands here unless they add it to the worklog (sub-tasks go with their parent), for an admin or manager to **accept** (move it to the worklog, the board or a cycle) or **decline** (it's deleted). **Worklog**: accepted work waiting to be planned (also anything left on a Board or in Cycles that were turned off). Work in either has **no status**: where it waits is its status, until it goes to the Board or a cycle and starts at the first To Do one. Admins and managers can **close** worklog issues without planning them (*Close as* in a row's menu, or the issue's Status field). With **Cycles** on, the **current and upcoming cycle** sit between the two with their open issues (what's done is counted; the cycle's name opens it). Admins and managers drag between and within them, create inline, and push issues on to the **Board** or the **current or upcoming cycle**; members propose issues to Triage or add them to the worklog, and set epics and flags. The Board's filters narrow every list: words, people's avatars (owner or assignee), the **Filter** button (its Status only where something has one: a cycle's issues; the rest is *No status*), the project's **saved filters** and *Flagged*. The **Epics** panel (the Epics button, or press **E**; remembered per browser) lists the open epics with their progress (done epics on request), *Issues without epic* and *Create epic*: click one to filter the lists to it (the Filter button's *Parent*), or drop a row on it to move the row there. Each row shows its epic as a chip: click it (or use the row's menu) to change the epic, open it or remove it; each epic in the panel has an icon that opens it. Clicking a row opens the issue. Admins and managers **select** rows to move them together: tick their checkboxes (or Cmd/Ctrl-click to add or drop one, Shift-click for a range), then use the selection's bar (*Move to*, *Epic*, *Decline* for triage), a selected row's menu, or drag one of them: the rest follow. Esc clears the selection. |
| **Tests** | Each project's **end-to-end test cases** as a sheet that works like Google Sheets: a key each (`WEB-T12`), a summary, description (the steps), expected result, **type** and **level** (from the project's lists), impacted areas, and the issue it was written for. Type into any cell (Enter saves and goes down, Tab goes right), type a summary in the last row to add a case, drag a row's number (or Alt+Shift+↑↓) to reorder, Cmd/Ctrl+Z to undo. **Copy and paste with Google Sheets** both ways: a block pasted over cells changes them, rows past the end become new cases, and a pasted **header row** (Summary, Steps, Expected result, Type, Level, Impacted areas, Status, Reason…) matches the columns by name, so a QA sheet comes in with one paste. **Results:** in the Status column press **P**, **F**, **B** or **S** (or the Mark buttons) to record pass, fail, blocked or skipped for every selected case, on the **environment** you pick (Local, Dev, Staging, Prod…); a fail or block asks why. Each case shows its latest result, who recorded it and when; its full history is a click away. Filter by type, level, status (or *not run*), area, issue and text, and **group by** type, level, impacted area or issue: each group has a header with its counts that folds it away, or selects its cases to mark them at once (a case with several areas is under each; a case moves only within its group). The filter and grouping are in the URL. Live as others edit. **On an issue**, its own cases, as the same sheet. **From AI tools, test reporters and CI**: QA working in a development repo with Claude Code (or any MCP or HTTP tool) read a ticket, save reviewed cases, link the Playwright tests that automate them and publish real runs, through the `api` function and their own **API token** (see *The API* below). A **Runs** view lists each run (environment; a person's local run or the cloud's; repo, branch, commit; counts); a case shows the script that automates it (flagged once the case changes after it), and its history lists every result with its run and every change, marked *API* with the reason given. |
| **ChatGPT, Claude and scripts** | Connect ChatGPT or Claude (account menu → *Apps and API tokens* has the address) and groom by asking: search, read, create (an epic with its stories in one go), change, move, order, flag, link and comment on issues; plan releases; save filters; keep your todos and notes. It works as you, everything by name, and is told what was refused and why. It can't delete anything or change settings. Scripts do the same with an **API token**. See *The API* below. |
| **Development** | A project's **GitHub** work beside its issues: open pull requests and drafts first, then merged and closed ones, branches with no pull request yet, and the latest 100 commits. Filter by words, repository or author (kept in the URL). Anything that names an issue's key is there by itself; nothing is linked by hand. Cards on the board and rows in a cycle carry a small pull request icon in its state's colour. Needs GitHub connected once (*Setup*, step 5). |
| **Issues list** | Every issue you can see (a project has no Issues tab of its own; old `/projects/KEY/issues` links land here, filtered to it). **Filter by any field**: project, type, status, owner, assignees and priority are always there, owner and assignees each on their own; **More** adds the rest (*Owner or assignee* for either, cycle, epic, parent, release, place, labels, effort, reporter, who created it, start / due / created / updated / resolved dates, resolution, flagged, **age** and **age in status** in days, which find open work only, and each project's **custom fields**). Cycles are chosen by name or as **Current** / **Upcoming**, which follow the calendar. Statuses several projects share are one choice. **Group** by type, status, owner, assignees, priority, cycle, release, epic, effort, project, reporter, labels or a custom field: each group shows its count and effort and folds away (an issue with several assignees or labels is under each; up to 3,000 issues). **Columns** picks what each row shows, custom fields, *Age* and *Age in status* included; each column shows its own field only (labels and a flag's reason are in theirs). All of it is in the URL, so a list is a link to share. **Save** it by name, filter, order, grouping and columns together, and say **who can see it**: only you, specific people (anyone in the company), or the people on the projects it filters by (it follows the filter's projects). Only its owner changes, shares or deletes it; anyone who opens it can change what they see for themselves. **Pin** any filter you can see to the navigation, under *Issues*: pins are your own. CSV download. |
| **Releases** | Plan versions (a release date is required, a start date optional), track progress, release (moving unfinished work on), **archive** any release (unarchiving puts it back as released or unreleased, as it was; archiving never skips its approval) or delete it. A release's page leads with its internal **description**, then its **release notes**, rich text written for people outside the team (public one day), started from a **draft of what is done** grouped by type; copy them as text, or **Open in Google Docs** (copies them with their formatting and opens a new Google Doc to paste into). Its issues follow. Down the right: its status and dates, its **approval**, and its **outlook**: the Summary's release judgement (progress, time gone against work done, the forecast, what has no owner, is unestimated or blocked). On a phone the status and approval come first. **Approvals**: a project's managers name approvers (anyone who can see the project). Each approves or rejects once, a rejection saying why; the decision stands until approval is asked for again. Approved by everyone, the release is **locked**: its details, notes and approvers don't change until a manager asks for approval again. A release with approvers goes out only once all of them approved. **Adding an issue to the release or taking one out asks them all again.** The releases list shows where each one's approval stands. |
| **Summary** | Per project, what to act on rather than counts. Each widget loads by itself (only once it scrolls into view) and says so if it can't, without holding up the rest. **Next release** (most prominent): how much is done by issues and effort, days left, the time gone against the work done, and a **forecast**: the team's weekly finished counts over the last eight weeks replayed 2,000 times against what is left, giving the date it is 50% and 85% likely to be done and the chance of making the release date. *On track* at 80% or more, *At risk* from 50%, *Off track* below, *Overdue* past the date; with less than three weeks of finished work it is *At risk* when more than 20 points more of its time than of its work has gone. Also what has no owner, is unestimated or blocked. **Cycle health** (with Cycles): the burndown, and the pace so far carried to the end date: *On track* if nothing would be left, *At risk* if up to 15% of the starting scope would, else *Will spill ~N*; a finished cycle says what *spilled* (rolled over); plus work added since it started and what the last cycle spilled. **Cycle time & throughput**: issues finished each week and the median time from first in progress to done, over 12 weeks. **Needs attention**: open work that is flagged (with its reason), blocked by an open issue, overdue, in progress longer than 85% of recent work took (two weeks until five things have finished), or in the current cycle or next release with no owner or no estimate. **Time in status**: per status, how many sit there now, how many passed through and how long they stayed (median and total), for the current cycle or a period; the slowest in-progress status is flagged as the bottleneck. **People**: per owner (assignees don't count), what they finished (issues, effort), their **on-time** rate and cycle time, all time or a period. On time means done by the due date; with no due date, done within its cycle without ever rolling over; issues with neither aren't judged. **Leaderboard**: this cycle (without Cycles: the last 30 days), by effort, then on-time rate. **Epics in progress**: progress against their dates (*Overdue*, *At risk* when time runs more than 20 points ahead of work, *On track*). **Recent activity**. Only *standard* issues count as work (epics and sub-tasks don't). Project admins **Customize** the summary for everyone: which widgets, in what order (drag them by their handles), or back to the default; the classic reports are widgets to add: **velocity** and the **cycle report** (with Cycles), **created vs resolved** and **cumulative flow**. |
| **Project features** | A project's admins can turn off what it doesn't use (*Settings → Features*): **Board**, **Cycles**, **Timeline**, **Calendar**, **Releases**, **Docs**, **Development**, **Tests** (the order of their tabs); Triage and the Worklog are always there. All start off for a new project. Off hides the tab for everyone (its address opens the summary) and changes no data; nothing new can be pushed onto a Board or into Cycles that are off (what's already there is listed in the worklog), and cycles don't move on while off (they catch up when turned back on). With **Tests** off, issues don't show their test cases either (tools can still record through the API). With **Development** off, issues and cards show nothing from GitHub either (it is still recorded). With **Releases** off the release field is hidden on issues (each keeps its value, back when it is turned on), and the release widget and release dates on the calendars go too. |
| **Docs** | Links to a project's Google Docs, Sheets, Slides and Drive files: **New** opens Google's own page for a new Doc, Sheet or Slides in a tab (made in your own Drive), then asks for its link; **Link existing** takes a pasted link. Preview them in the app, open them in Google. Only the link is kept; share the file with the team in Google. Also per issue. |
| **Calendar** | Your **meetings**, from your own **Google Calendar** (read-only, visible only to you, connected by signing in), with what the app itself dates alongside: **epics** across their start to due dates, the **issues you own or are assigned to** with a start or due date, **releases** and **your todos**. No cycles. Each is a layer you can turn off (remembered on this device), and the view can be narrowed to one project. A **week** by default (a day on phones) as a timeline of one-hour slots, like Google Calendar; or a **day** or **month**. **Clicking anything opens it in a dialog**: a meeting shows its details, guests and a Join button, with **your notes on it**; a release its dates and progress; a todo lets you tick it off or move it; an issue opens over the page. Nothing is created on the calendar: meetings are made in Google Calendar. |
| **Project calendar** | Each project's **Calendar** tab: its releases and epics and your todos on it; its other dated issues and your meetings on request. |
| **Todos** | Your **Inbox** and your **lists** (make, rename, recolour, delete; a deleted list's todos go back to the Inbox), with **Today**, **Tomorrow** and **This week** beside them across every list (show the ones you want, remembered on this device). One line to add a todo, with icons for its **due day**, **issue**, **project** and **list** that turn into chips once set; it shows a spinner while saving and adds once however often Enter is pressed. A todo has a due day and an optional issue or project (an issue's todo is in its project). **Share a list** to work on it together, like a small project: open it, press **Share** and add people. Everyone on it sees the whole list, live, adds todos and more people, and edits, ticks off, moves, deletes and **assigns** its todos, only ever to someone on the list. You're notified when a list is shared with you or a todo is assigned to you. What's assigned to someone else stays out of your Today, Home and calendar; what's assigned to nobody shows for everyone. A todo you move to your Inbox or a list of your own becomes yours. Only the owner renames or deletes the list or takes people off it; anyone else can **leave** it. Someone who leaves or is taken off is unassigned from its todos, and what they added stays. Deleting a shared list sends each todo back to the Inbox of whoever added it. A todo outside a shared list is yours alone and has no assignee. |
| **Notes** | Your own sticky notes, private to you: a colour (yellow unless you pick one), your own labels, optionally a project, and **pinned** to Home if you like (pinned ones come first). **Every meeting has a note**: write it in the meeting's dialog, or on Home while the meeting is on; it saves as you type, titled after the meeting, and is one of your notes from then on (each occurrence of a repeating meeting has its own). Search and filter by label, colour and project; the filter lives in the URL. To see your notes on a project, filter by it. A note **saves itself** as you write (a moment after you stop, and when you close it); there is no Save button. A note is **archived** before it can be deleted: **Archived** on the notes page lists archived notes, to restore or delete for good. |
| **Search** | **Cmd/Ctrl+S** (or the search box in the header): one box, results grouped as **Issues**, **Todos**, **Notes** and **Help** (the Help Center's guides), at most five of each. Your todos and notes stay yours: search only finds your own notes, and todos of yours or on your lists. A key like `WEB-12` opens that issue; arrow keys and Enter pick a result; *Search all issues* opens the Issues list with the words. |
| **Create** | The **Create** button or **Cmd/Ctrl+K** asks what to make: **1** an issue, **2** a todo, **3** a note. Press the number, or click or use the arrow keys, to open that form. (Meetings are made in Google Calendar.) |
| **Work** | Your projects as cards (all of them for a workspace admin; **All projects** adds the open ones, **Archived** the archived), each with its current cycle's progress; side by side, to scroll, on a phone. Under them, **My issues** (the open issues you own or are assigned to) and **Recent activity**: the issues you watch (you watch what you report, own, are assigned or comment on), most recently active first, each saying who last did what. Admins create projects here. |
| **Home** | Up front, **the meeting you're in** (or the next one today, or the one that just ended), from your Google Calendar: how long it has left, a Join button, its guests, what's later today, and **your notes on it, open to type into**. Then four panels: an **agenda** for **Today** or **This week** (by day: your meetings, releases, your issues due and your todos, each marked differently, meetings you've taken notes on flagged, anything overdue pinned on top in red; click a meeting or release to open it); your **todos**; **My issues**, those you own or are assigned to; your **pinned notes**. **On a phone** Home is one compact view: the date (with what's overdue), the meeting now as one card with **Join** and **Note** (your note on it opens in a sheet), a strip of the next seven days (a dot where something's on), and the day you pick; the full calendar is one tap away. |
| **Notifications** | In the app (live): made an issue's owner or assigned to it, mentioned, a comment or status change on something you watch, a todo list shared with you, a todo assigned to you. **On your devices** (push), even with the app closed, once you turn them on. The bell has two tabs, **Activity** and **Mentions** (only what @mentions you), each with its unread count; *Mark all read* and *Clear read* act on the tab shown. Opening an issue marks its notifications read. In **Google Chat**: per project, the events it picks, each issue in its own thread; plus a company space for releases. |
| **Help Center** | **Help**, at the foot of the navigation: guides over whatever page you're on, by topic, with a search of everything they say (headings and text; the word found is marked). First, *Apps and APIs*: connecting ChatGPT, Claude or any MCP tool, and the REST API, with this workspace's own addresses to copy. A guide and each of its sections has a link to share (`?help=rest-api.errors`); **Cmd/Ctrl+S** finds guides too. Developers add one as a Markdown file: see `src/help/README.md`. |
| **Feedback** | A button at the foot of the navigation, beside *Help* and above *Collapse* and *Install* (icons when the navigation is folded; also in a phone's navigation): pick **Bug** or **Suggestion**, write a message, **Send**. It is posted to the team's Google Chat space with your name, email, title and workspace role. If it can't be sent it says so and keeps your words; the app stores no copy. |
| **Admin** | People (add by company email, roles, deactivate), issue types, the company Chat space. Workspace admins reach it from the **Admin** button in the header, beside their avatar. |

A project's header and tabs stay put while its page scrolls beneath them (on
a phone on its side, too short to share, the whole page scrolls). Each board
column scrolls on its own, its heading and *Create issue* always in view; by
owner or epic, the lanes scroll together. In the worklog and a cycle's list,
the header of the section you're in stays at the top until the next takes its
place. The timeline keeps its months, cycles and releases at the top as the
epics scroll. Board columns are all one width, set by the size of the window
and not by how many there are: a board with more than fit scrolls sideways.
Project settings are a menu down the left (a row of chips on a
phone). Under **Data** are the labels no issue has any more, to delete
singly or all at once. Labels are made by typing them on an issue.

Everything works on desktop, tablet and phone: boards scroll sideways,
dialogs go full screen, lists become cards, the calendar opens on a single day.

**Getting around.** The navigation is **Home**, **Calendar**, **Work**,
**Todos** and **Notes**, then **Issues** (the whole list) with your pinned
views under it. On a phone, a bar at the foot of the screen holds **Home**,
**Work**, **Todos** and **Notes** (the calendar is reached from Home); the
menu button still opens the full navigation.

## One look across the Elevance apps

Work, Support, People and Grow wear the same shell, so switching between them does not feel like changing product:

- **Header**: the app switcher, the app's logo and name on the left; your avatar with your name and role on the right, opening a menu that starts with who you are.
- **Navigation** on the left, with the current page tinted. (Work alone, for now, also has a bar of four tabs at the foot of a phone's screen, an Admin button in the header, and the *Help* and *Feedback* buttons above Collapse.) **Collapse**, at its foot, folds it to a rail of icons (hover one for its name) and expands it again. The choice is remembered and shared by the four apps, so the screen keeps its shape as you switch.
- **Type and colour**: Inter (Grow still uses Roboto), bold page titles, the same indigo, corners, buttons and table headings.
- **Light or dark**: **account menu → Theme** picks *Light*, *Dark* or *System* (follow the device; the default). The choice is remembered in the browser and shared by the four apps.

The look is set in `src/theme` and the shell in the layout component of each app. They are kept the same by hand: a change to one belongs in all four.

## Switching between the Elevance apps

The grid icon at the top left opens the **app switcher**: Work, Support, People and Grow. Picking one opens that app; the one you are in is marked *You are here*. It is not shown when an app runs installed (from its own icon): each installed app stays in its own window.

**You are not asked to sign in again.** Each app has its own database and its own session, so the switcher is a link that carries your company email (`?sso=you@…`). An app that opens with no session hands that email to Google as a hint and skips the account chooser; Google already knows you, so you land signed in without seeing a screen. If you are not signed in to Google with that account, Google asks as usual.

- The email is only a hint. Who gets in is still decided by Google and by the receiving app's own rules, so being sent to an app you have no account in ends on its login page, saying so.
- Only an `@elevancelabs.com` address is ever sent or accepted.
- The hint is used once and removed from the address, so a reload or a bookmark never carries it.
- By default each app is the sibling folder beside this one (`…/elevance-work/`, `…/elevance-support/`, `…/elevance-people/`, `…/elevance-grow/`). To place one elsewhere (a custom domain, or another port in development), set `VITE_SUITE_WORK_URL`, `VITE_SUITE_SUPPORT_URL`, `VITE_SUITE_PEOPLE_URL` or `VITE_SUITE_GROW_URL` at build time.

## Installing it as an app

Elevance Work can be **installed** (a PWA). It then opens in its own window (or full screen from the home screen) with its own icon.

- **The Install button.** On a computer it sits at the foot of the navigation, beside *Collapse* (an icon above it when the navigation is folded). On a phone or narrow window it leads the navigation as *Get the app*, with an **×** that hides it for good in that browser.
- **What it does depends on the browser.** Where the browser lets a page ask (Chrome, Edge and Samsung Internet on a computer or Android), it opens the browser's own install dialog. Everywhere else, including every iPhone and iPad and Safari on a Mac, it shows the steps for that device and browser: the share sheet's *Add to Home Screen* on an iPhone, *File → Add to Dock* in Safari on a Mac, the menu path in Chrome or Edge, and "open this in Safari / Chrome first" inside another app's built-in browser. Firefox on a computer cannot install web apps, and says so.
- **Nothing is offered once you are in the app.** The button is hidden when the page is running installed, and disappears as soon as an install finishes.
- You can still install by hand: *Install app* in Chrome or Edge's address bar, or *Add to Home Screen* from Safari's share menu.
- **iPhones open links in Safari, not the app.** iOS has no way for a home-screen app to take over its links, so a link shared in Google Chat opens in Safari (or in Chat's own browser).

- **What is kept on the device** is the app itself (scripts, styles, fonts, icons), so it opens at once. **Nothing from Supabase is ever cached**: every record is fetched each time, and none of it is readable offline. Without a connection the app opens and shows nothing.
- **A new version waits to be asked.** After a deploy the app says *"A new version is available"* with a **Reload** button. Until you press it, or close every window of the app, you keep the build you started with.
- **Opening the app uses the copy on the device.** The app starts from the version it keeps, without waiting on the host, so it opens at once. A deploy arrives through the prompt above: the app looks for one each time it opens or comes back to the front.
- No working offline.

It is built by [`vite.pwa.ts`](vite.pwa.ts), a small build plugin with no dependency, which writes `manifest.webmanifest` and `sw.js` at build time. The icons are in `public/icons/`; replace those files to change the artwork, keeping it inside the middle 80% of the square (phones crop it to a circle). `badge-96.png` is the small white silhouette Android shows in the status bar. Our apps are served from one origin, so the service worker only answers for, and only clears caches belonging to, its own folder.

## Notifications on your devices

Everything in the bell can also arrive on your phone or computer as a
notification, even with the app closed.

- **Turning them on is per device.** The bell offers it (*Turn on*, or *Not now* for a week), and so does **account menu → Notifications**, which also sends a test and lists every device you've turned them on for, to remove.
- **Where it works:** Chrome, Edge, Firefox and Samsung Internet on a computer or Android, in a tab or installed; Safari on a Mac. **On an iPhone or iPad only once the app is on the Home Screen** (iOS 16.4+): Safari in a tab cannot have them, and the bell says to install first.
- **"Stopped" is said, not hidden.** If a device that had them stops (you blocked them, removed it from another device, or the browser dropped it), the bell gets a dot and says so until it's turned back on.
- **A notification shows the issue, who did what, and for a comment or mention its words.** One per issue: a newer one replaces the older. Tapping it opens the issue, in the open app window if there is one. An installed app's icon shows the unread count.
- **A shared computer hands over.** Signing out turns them off on that device; whoever turns them on there next gets their own, never the last person's.
- **Private in transit.** Each one is encrypted to the device, so the push service carrying it (Google, Apple, Mozilla) can't read it. Deactivating someone removes their devices.

## Who can do what

Two layers: a **workspace role**, and a **project role** per project.

| | Workspace admin | Project admin | Project manager | Project member | Project viewer | Not in the project |
|---|---|---|---|---|---|---|
| See the project and its issues | ✓ (all) | ✓ | ✓ | ✓ | ✓ | only if the project is **open** (then as a viewer) |
| Comment, react to comments, watch; approve a release you're named on | ✓ | ✓ | ✓ | ✓ | ✓ | open projects only |
| Add issues to Triage or the worklog, add sub-tasks, edit issues (incl. their release; flag them), move cards across the board and cycles, attach files, add docs | ✓ | ✓ | ✓ | ✓ | | |
| Add issues straight to the board or a cycle, accept or decline triage, push issues to the board or a cycle (or back), close or reopen issues in the worklog (epics too), name cycles | ✓ | ✓ | ✓ | | | |
| Write test cases, record their results (viewers read them) | ✓ | ✓ | ✓ | ✓ | | |
| Make your own API tokens (they act as you, with your role in each project) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Delete a test run (and its results) | ✓ | ✓ | ✓ | | | |
| Manage releases (plan, notes, approvers, release, delete); delete issues; remove others' comments (a manager within 15 minutes of posting), files, web links and docs | ✓ | ✓ | ✓ | | | |
| Project settings, people, workflow, board columns, fields, features and cycle length, test lists and CI tokens, Chat, the Summary's widgets | ✓ | ✓ | | | | |
| Create and delete projects; people; issue types; workspace settings | ✓ | | | | | |

- An **archived** project is read-only for everyone but workspace admins.
- The **calendar** shows only what you can see: epics, issues and releases
  of projects you can see, and your own todos and meetings.
- **Your Google Calendar** is shown only to you. Nobody else, admins
  included, can see it through the app; deactivating someone drops their
  connection. Once connected it stays connected: there is no *Disconnect*
  in the app.
- **Notes** (with their labels) are private, even from admins. A **todo list**
  and everything on it is seen only by its owner and the people they share
  it with, a todo on no list only by its owner: admins included, nobody
  else. A **saved filter** is
  private (from admins too) unless its owner shares it with named people or
  with the projects it filters by: then whoever can see any one of those
  projects sees it, which includes workspace admins. It never shows anyone an
  issue they couldn't already see.
- A deactivated person can't sign in, drops off pickers, and keeps their
  name on what they wrote.

All of this is enforced in the database (row-level security, column grants,
triggers), not just hidden in the UI.

---

## Setting it up

### 1. Supabase

1. Create a project. In **Database → Extensions**, enable **pg_net**
   (Vault is on by default).
2. Apply the schema: `supabase link --project-ref <ref>` then
   `supabase db push` (runs `supabase/migrations/`).
3. **Auth → Providers → Google**: enable it with an OAuth client from
   Google Cloud (Web application; authorised redirect URI
   `https://<ref>.supabase.co/auth/v1/callback`). Turn email sign-ups off.
   For *your own Google Calendar* in the app, the client's Google Cloud
   project needs the **Google Calendar API** enabled, and its OAuth consent
   screen (*Internal*) the scope `…/auth/calendar.events.readonly`. Keep the
   client ID and secret: the `google-calendar` function needs them too.
4. **Auth → URL configuration**: set the site URL and add the deployed
   app's address (and `http://localhost:5173` for development) to the
   redirect URLs.
5. Optional hardening: **Auth → Hooks → Before User Created** →
   `public.hook_before_user_created`, so nobody without a profile even gets
   an auth user.
6. Add the first admin in the SQL editor (everyone else is added in the app,
   under *Admin → People*):

   ```sql
   insert into public.profiles (email, full_name, app_role)
   values ('you@elevancelabs.com', 'Your Name', 'admin');
   ```

### 2. The app

```bash
cp .env.example .env      # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
yarn install
yarn dev                  # http://localhost:5173
```

For the titles and icons of **web links** on issues, deploy the function that
reads the linked pages (it needs no secrets of its own; without it links are
added with no suggested title and a plain icon):

```bash
supabase functions deploy link-preview
```

It reads only public web addresses, as a visitor who isn't signed in.

### 3. Google Workspace

`calendar-sync` acts as a **service account**. It needs no Workspace admin
rights and no domain-wide delegation. (Issue files are kept in Supabase
Storage, in the private `attachments` bucket the migrations make; nothing
to set up.)

1. In Google Cloud, enable the **Google Calendar API**, create a service
   account, and download a JSON key.
2. **Upgrading from the Drive version?** Remove the retired function and its
   secrets: `supabase functions delete drive` and
   `supabase secrets unset DRIVE_ROOT_FOLDER_ID DRIVE_SHARE_DOMAIN`. The
   service account can leave the shared drive.
3. **Calendar**: make a calendar for release dates (e.g. *Elevance Work*),
   share it with everyone in the organisation (*See all event details*) so
   they can add it, and with the service account (*Make changes to events*).
   Its ID (Settings → Integrate calendar) is `GOOGLE_CALENDAR_ID`.
4. Set the function secrets:

   ```bash
   supabase secrets set \
     GOOGLE_SERVICE_ACCOUNT="$(cat service-account.json)" \
     GOOGLE_CALENDAR_ID=<calendar id> \
     FUNCTIONS_SHARED_SECRET=<a long random string> \
     GOOGLE_OAUTH_CLIENT_ID=<the Supabase Google provider's client id> \
     GOOGLE_OAUTH_CLIENT_SECRET=<its secret> \
     GOOGLE_TOKEN_KEY=<another long random string, 32+ characters> \
     APP_BASE_URL=https://<where the app is deployed> \
     APP_ORIGIN=https://<its origin, for CORS>
   ```

   `GOOGLE_TOKEN_KEY` encrypts the Google Calendar grants people give;
   changing it disconnects everyone (they connect again).
5. Deploy the functions:

   ```bash
   supabase functions deploy google-calendar
   supabase functions deploy notify-chat --no-verify-jwt
   supabase functions deploy calendar-sync --no-verify-jwt
   ```

   `google-calendar` is called by signed-in people. The other two are called only by
   the database, which authenticates with the shared secret instead of a
   user's token.
6. Tell the database where the functions are (SQL editor). Until both
   secrets exist, the database simply doesn't call out: right for local
   and preview databases.

   ```sql
   select vault.create_secret('https://<ref>.supabase.co/functions/v1', 'functions_url');
   select vault.create_secret('<the same FUNCTIONS_SHARED_SECRET>', 'functions_secret');
   ```

   The same two secrets let the database call `push-send` (device
   notifications), below.

7. **Chat**: in a Google Chat space, *Apps & integrations → Webhooks → Add
   webhook*, and paste its address into a project's *Settings → Google
   Chat* (or, for the company space, *Admin → Workspace*).

8. **Feedback** (bug reports and suggestions, from the button at the foot
   of the navigation) goes to a space of its own. Make a webhook there the same
   way; its address is a secret, so it is set on the function and never
   committed:

   ```bash
   supabase secrets set FEEDBACK_CHAT_WEBHOOK_URL='<the webhook address>'
   supabase functions deploy feedback
   ```

   Until it is set, sending says that feedback isn't set up yet.

### 4. Notifications on devices (optional)

Needs the two Vault secrets from *Google Workspace*, step 6. Without this the bell still works;
the app just never offers device notifications.

1. Make a key pair: `yarn vapid-keys`. It prints both halves and the commands below.
2. Give both to the function, with an address the push services can contact, and deploy it:

   ```bash
   supabase secrets set VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> \
     VAPID_SUBJECT=mailto:<a team address>
   supabase functions deploy push-send --no-verify-jwt
   ```

3. Give the public half to the app at build time: `VITE_VAPID_PUBLIC_KEY` in
   `.env`, and as a repository **Variable** for the deploy.

Changing the pair later is allowed, but everyone has to turn notifications
back on.

### 5. GitHub (optional)

An issue lists the pull requests, branches and commits that name its key
(`WEB-12`) in a **branch name, a commit message or a pull request title**.
Case doesn't matter in a branch name (`feature/web-12-footer`). Nothing in
GitHub changes an issue; the links are only shown, under *Development* on
the issue, on its card, and in the project's **Development** tab. Projects
start with it off: turn it on in *Settings → Features*.

1. Pick a long random string and set it as the function's secret, then deploy
   the function. It is called by GitHub, not by a signed-in person, so it
   checks GitHub's signature instead of a token:

   ```bash
   supabase secrets set GITHUB_WEBHOOK_SECRET=<a long random string>
   supabase functions deploy github --no-verify-jwt
   ```

2. In GitHub, add a webhook on the **organisation** (Settings → Webhooks), or
   on single repositories:
   - Payload URL: `https://<ref>.supabase.co/functions/v1/github`
   - Content type: `application/json` (not GitHub's default; the function
     refuses anything else, so the webhook's first ping shows it)
   - Secret: the same string
   - Events: *Pushes*, *Branch or tag creation*, *Branch or tag deletion*,
     *Pull requests*

GitHub shows each delivery and its answer under the webhook's *Recent
deliveries*, and can redeliver one. Links start from the day the webhook is
added: earlier branches and pull requests appear the next time they change.
Deleting a branch removes its link; commits stay, and so do pull requests,
unless one is renamed so it no longer names the issue.

### 6. The API: ChatGPT, Claude and scripts (optional)

One function, `api`, lets the apps a person allows work here **as them**:
find, write and groom issues, releases, cycles' goals, tests and saved
filters, and their own todos and notes. ChatGPT and Claude connect to it as a
custom connector (MCP) and each person signs in; scripts, Claude Code, the
Playwright reporter and CI use an **API token** instead.

1. **Deploy** it, after `supabase db push` (its migration comes first):

   ```bash
   supabase functions deploy api --no-verify-jwt
   supabase functions deploy google-calendar
   supabase functions deploy feedback
   ```

   The last two only gain a check that refuses connected apps. If the older
   `qa-api` function is deployed, move whatever uses it to the address below,
   then remove it: `supabase functions delete qa-api`. Tokens already made
   keep working, for tests as before.

2. **Let apps sign people in.** In the Supabase dashboard, *Authentication →
   OAuth Server* (in beta at Supabase): enable it, set the **Authorization
   Path** to `/`, and allow **dynamic client registration**, which is how
   ChatGPT and Claude introduce themselves. The path is added to the *Site
   URL* (Authentication → URL Configuration), which must be the app's own
   address, e.g. `https://<org>.github.io/elevance-work`: its page is where
   people are asked.

3. **Connect.** The address, also under account menu → *Apps and API
   tokens*:

   ```
   https://<ref>.supabase.co/functions/v1/api/mcp
   ```

   - **ChatGPT** (on the web; done on a Business plan, without being an admin):
     *Plugins → Add → Add custom MCP server*, the address as its Server URL,
     OAuth, then *Create as a plugin*. ChatGPT asks before each change unless
     told otherwise.
   - **Claude**: *Plugins → Add → Add custom connector*, the address as its
     Server URL, then confirm.

   The Help Center has both, step by step, for everyone.

   Each person is then sent to the app, signs in, sees who is asking and
   where the answer goes, and allows it.

4. **Tokens for everything** (only if scripts should reach more than tests)
   need the key the project signs sessions with, so that the function can act
   as the token's person:

   ```bash
   supabase secrets set API_JWT_KEY='<key>'
   ```

   It is an ES256 private key as JWK (`supabase gen signing-key --algorithm
   ES256`, imported under *Project Settings → JWT Keys*), or the legacy JWT
   secret while the project still uses it. It can sign in as anyone: keep it
   only there. Without it, ChatGPT, Claude and tokens for tests still work.

The same tools are plain HTTP, `POST …/functions/v1/api/v1/<tool>` with the
arguments as a JSON body and `Authorization: Bearer elw_…`;
`GET …/functions/v1/api/v1/tools` lists them with what each takes.

**QA automation.** In each product repo, QA work with Claude Code (or any
tool that speaks MCP or HTTP): read a ticket, save reviewed test cases, link
Playwright tests to them, publish runs. Its `.mcp.json` points at `…/api/mcp`
with a token from the environment (a new token's dialog shows both to paste);
their skills, testing rules and the reporter that posts runs through
`start_run` / `record_results` / `finish_run` live in that repo, not here. A
pipeline uses a project's **CI token** (project settings → *Tests*).

### 7. Deploying

Pushes to `main` run `.github/workflows/deploy.yml`: lint, typecheck,
browser tests, database tests, schema check, build, then deploy to GitHub
Pages. Set the repository **Variables** `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` (and `VITE_VAPID_PUBLIC_KEY` for device
notifications), and enable Pages with *GitHub Actions* as the
source. The app uses a hash router, so no rewrites are needed.

---

## Developing

| Command | |
|---|---|
| `yarn dev` | The app on :5173 against the project in `.env`. |
| `yarn lint` | oxlint; warnings fail. |
| `yarn typecheck` | The app, the tests, and the Edge Functions. |
| `yarn test` | Browser tests (`test/*.test.ts(x)`): the real app in jsdom against an in-memory Supabase. |
| `yarn test:sql` | Database tests (`test/sql/*.test.sql`): RLS, grants, triggers and RPCs, as real signed-in people, on a throwaway Postgres. |
| `yarn check:schema` | Proves `supabase/schema.sql` equals the migrations. |
| `yarn build` | Typecheck, then the production bundle in `dist/`. |
| `yarn vapid-keys` | A fresh key pair for device notifications. |

`test:sql` and `check:schema` need the Postgres server binaries on `PATH`
(`brew install postgresql@16`, then
`export PATH=/opt/homebrew/opt/postgresql@16/bin:$PATH`).

A database change is a new migration **and** the same end state in
`supabase/schema.sql`, plus `src/lib/types.ts` for column changes; see
`CLAUDE.md`.

---

## How things behave

- **Issue keys never change.** A project's key is fixed at creation, and
  an issue can't move to another project. Numbers are never reused.
- **Putting lists in order.** A project's statuses, board columns and custom
  fields (*Settings*) and the Summary's widgets (*Customize*) are dragged by the
  handle at the start of their row, with a mouse or finger; from the keyboard,
  Space lifts a row, the arrows move it, Space drops it and Esc puts it back.
- **Workflow.** Any status can move to any other, unless a project admin
  restricts the moves (*Settings → Workflow → Moves*: a grid of from / to,
  saved at once; restricting starts with every move ticked, and it warns of
  a status nothing reaches or that nothing leaves). Then the database
  refuses any other move, and the board, cycles and issue view only offer
  the allowed ones. A new issue on the board or in a cycle may start in
  any status. Each status has a
  category (to do / in progress / done); moving into a done one stamps the
  issue resolved, moving out reopens it. A project always keeps at least
  one to-do and one done status, and a status still in use can't be
  deleted.
- **No status in Triage and the Worklog.** Open work there shows *Triage* or
  *Worklog* where its status would be, and can't be given one. Moved to the
  Board or a cycle it starts at the project's first to-do status; moved back
  it loses the one it had (the app asks first if it was in progress, and its
  history keeps it). An admin or manager may close work in the Worklog
  (never in Triage: accept it or decline it) and reopen it; that is also how
  an epic is finished. Finished work stays finished wherever it's moved.
  Reports count waiting work as not started.
- **Hierarchy.** An epic has no parent; a standard issue may sit under an
  epic; a sub-task always sits under a standard issue and goes wherever it
  goes. Deleting a standard issue deletes its sub-tasks; deleting an epic
  keeps its issues. Epics stay in Triage or the Worklog.
- **Places.** An issue sits in one place: Triage, the Worklog, the Board
  or a cycle. Only a project's admins and managers move it, or add it
  to the Board or a cycle; members add to Triage (where theirs go unless
  they choose) or straight to the Worklog. From the
  issue itself, *⋯ → Move…*; its Place is there to read. The
  database enforces this, not just the app.
- **Cycles.** Made and moved on only by the database, never by hand: one
  current and one upcoming per project, back to back, each the project's
  length. When one ends it records what it finished; open work rolls into
  the next, which records what it starts with. A past cycle can't be
  changed or take issues, and reopening one of its issues sends it back to
  the worklog.
- **Board columns.** Each status sits in one column or none; a new status
  gets a column of its own. Deleting a column takes its statuses off the
  board and changes no issue.
- **Flags.** A flag always has a reason; whoever can edit the issue
  flags it, changes the reason or removes it. Who flagged it and when are
  stamped by the database (a new reason keeps them). Flagging, changing the
  reason and removing the flag are in the issue's history and are posted
  as a comment by whoever did it, which tells the watchers as any comment
  does. A flag doesn't change the issue's status, but keeps it from being
  closed.
- **Closing.** An issue that is flagged, or has sub-tasks that aren't done,
  can't be closed (given a done status), wherever it is. The app says what's
  in the way, to remove the flag and close the sub-tasks right there (each
  as the done status you pick, when the project has several), and
  then closes it; anything else (a connected app, an older build) is refused
  by the database with the same reasons. A flagged sub-task needs its own
  flag removed first. An epic isn't held by its issues, only by its flag.
  What is already closed stays closed if it's flagged, or a sub-task is
  added or reopened, later.
- **Owner and assignees** must be able to edit the project (admins, managers
  and members, not viewers). An issue has one owner and up to 20 assignees,
  who never include the owner (the database keeps the list).
- **Work on the Board or in a cycle has an owner.** The database refuses
  putting an issue there without one, or taking the owner off one that's
  there; in Triage and the Worklog it may have none. The app asks who owns it
  as you plan it (several at once get the owner you pick, those that have one
  keep theirs). A sub-task without an owner takes its parent's. Issues there
  without one from before this rule stay, can be worked on and roll over,
  but need an owner to be moved: the *No owner* avatar finds them.
- **Names in the database.** The owner is `issues.assignee_id`, its name from
  before there were both, and the assignees are `issues.coassignee_ids`; a
  filter's `assignees` in an address is likewise the owner, `coassignees` the
  assignees and `involved` either.
- **Release approvals** are kept by the database: only an approver
  decides, once, through `release_decide`; someone who has decided stays an
  approver until a manager asks again (`release_request_approval`); an
  approved release can't be edited or given new approvers; it can't be
  released until every approver approved; and an issue moving in or out of
  it (or deleted from it) sends every decision back to pending. Once
  released, its approvals are a record.
- **Custom field values** are checked by the database against the field's
  kind and options. Removing an option doesn't break issues that use it;
  deleting a field drops its values the next time each issue is saved.
- **Notifications** never go to the person who caused them, or to someone
  who can't see the issue. One save tells each person one thing, the most
  direct: assigned, then mentioned, then a status change, then a comment
  (so an assignment that also mentions you is under Activity in the bell).
  An assignment made with a status change says both (*"Amna assigned you
  and moved it to In Progress"*). Device notifications are sent by the database after the
  write (like Chat), so a push service being down never fails a save; one
  save makes one call to send them, however many people it reaches.
- **Google is never in the way.** Chat and Calendar calls are queued by
  the database (pg_net) after the write succeeds; if Google is down, the
  issue is still saved. Unlinking a doc leaves the file in Google Drive.
- **Meetings live in Google Calendar.** The app keeps no calendar events of
  its own (it used to; a migration removed them, and their copies in the
  company calendar). It reads each person's own calendar, and pushes one
  thing the other way: **release dates**, one way into the company's Google
  Calendar (`calendar-sync`). Edit releases in the app; changes made to
  them in Google Calendar are overwritten on the next edit.
- **Your own Google Calendar** comes with signing in: Google sign-in also
  asks for read-only access to your events. Google only hands that grant
  over when it shows its consent screen, so on a browser that hasn't kept a
  grant yet, sign-in shows the consent screen; after that, signing in is
  one click again. *Calendar → Connect Google Calendar* remains only for
  someone who unticked calendar access, or is still in a session from
  before this existed. The
  `google-calendar` function keeps the grant (encrypted; no one can read it
  through the app) and reads your primary calendar when you open the
  calendar or Home; meetings themselves are never stored (a note on one
  keeps its id, title and day, to say which). Declined, cancelled and
  working-location entries are left out; clicking one opens it in a dialog
  in the app, with a link to Google Calendar there. The app offers no way to disconnect; removing the
  app under your Google account's *Third-party access* revokes the grant,
  after which the app asks you to connect again.
- **Notes** are plain text. Labels are each person's own: create them in
  *Notes → Labels* or by typing a new one on a note; removing a label
  takes it off your notes, which stay. A note can only be linked to a
  project you can see; if the project is deleted, the note stays,
  unlinked. A meeting has at most one note of yours; it can be unlinked
  from the note's dialog (and is linked only from the meeting). Notes are
  listed pinned first, then by when their text last changed (recolouring,
  relabelling or pinning doesn't move them). Only an archived note can be
  deleted (the database refuses otherwise); archiving unpins it, and an
  archived note is left out of search, Home and project tabs.
  Writing in a meeting's archived note brings it back.
- **Attachments** are up to 25 MB each, kept in Supabase Storage (a
  private bucket: only people who can see the issue can open them, through
  a link that lasts five minutes). Removing one deletes it for good, as
  does deleting its issue. Files attached before the move to Storage stay
  in Google Drive and open there. Files added with a comment are
  ordinary attachments: they show under the
  comment and in the issue's Attachments, and need the same rights (a
  project admin, manager or member; viewers can comment but not attach). You can add files
  only to your own comments; they upload once the comment is saved.
  Deleting the comment leaves its files on the issue.
- **Comments can be edited or deleted for 15 minutes**, by their author (a
  manager can delete others' too). After that only project and workspace
  admins can, and files can't be added to them by anyone else (the database
  refuses). Admins can edit or delete anyone's comment at any time; one they
  edit keeps its author and is marked edited. Deleting an issue deletes its
  comments, however old.
- **Replies are one level deep.** Any comment can be replied to, however
  old, by whoever may comment. Deleting a comment leaves its replies on the
  issue as comments of their own.
- **Rich text** (descriptions, comments) is sanitised when saved and again
  when shown. Tables are simple: a header row, add or delete rows and
  columns from the table button; no merged cells or column widths.
- **Test cases** are plain text. A case's type and level must be on the
  project's lists (**Settings → Tests**, project admins; a value taken off
  a list stays on the cases that have it but can't be chosen again), and so
  must a result's environment; values are matched ignoring case and spelt
  as the list spells them, so pasting `regression` gives `Regression`. A
  case's issue must be in the same project; deleting the issue keeps the
  case, without it. A result is never edited: record another, or **take
  back** your own (from the case's results, or with undo). A fail or a
  block always has a reason. Deleting a case deletes its results. Keys
  (`WEB-T12`) are numbered per project and never reused, ready to tag
  automated tests with.
- **Connected apps** (ChatGPT, Claude) act as whoever connected them, with
  their role in each project, and what they do is in that person's name.
  The database limits them further: an app is nobody's admin (no settings,
  people, tokens or webhooks), deletes nothing, and can't read your Google
  Calendar. An app only gets in once its person allows it, on a page that
  shows where the answer goes and warns when that isn't an address we know:
  an app can call itself anything. Disconnect one from *Apps and API tokens*;
  what it already holds stops working within the hour.
- **API tokens** act as the person who made them, under the same limits:
  for **everything** they can reach, or only **tests**, and each to read or
  also write. One limited to a project reaches only its tests; a project's
  **CI token** acts for no one, as a member of that project only. A token is
  shown once, and only its hash is kept; revoke it from the same place, and
  it stops at once. Expired, revoked, or its owner deactivated: it stops.
- **Test runs** are written only by the `api` function. A run is on one of the
  project's environments, by a person's token (*local*, theirs) or a CI
  token (*cloud*); its results can't be added once it is finished. A
  failure always has a reason: the reporter's own, or its error's first
  line. Changing a case's expected result through the API needs a reason,
  kept in the case's history. Deleting a run (managers) deletes its
  results; each case then shows the result it had before. A run's
  results come from Playwright through the reporter, never from someone
  saying so.
- **GitHub links** are written only by the `github` function: nobody can add,
  change or remove one in the app, and only text that is a real issue key
  links anything. Whoever can see the issue sees its links.
- **Shared links.** `?issue=KEY` on any page opens that issue over it;
  `/browse/KEY` is its own page. Filtered lists and report choices are in
  the URL too.
