// The pure rules in src/lib: reports rebuilt from history, the Summary's
// judgements and widgets, project features, the calendar's
// items and meetings, filters and their URL form, ranks, Google links, rich text, search, todo views,
// and test cases (spreadsheet text, cell values, their filter and groups).
import { setupDom, reporter } from './setup'
setupDom()

const { burndown, velocity, cycleReport, createdVsResolved, cumulativeFlow, stateAt, unitFor } =
  await import('../src/lib/reports')
const insights = await import('../src/lib/insights')
const widgetsLib = await import('../src/lib/widgets')
const features = await import('../src/lib/projectFeatures')
const { timelineRows } = await import('../src/lib/timeline')
const { monthGrid, calendarItems, datedWithin, currentMeeting, itemsOn, weekStart, weekDays, weekLabel, timedBlocks } = await import('../src/lib/calendar')
const { EMPTY_FILTER, applyFilter, filterFromSearch, filterToSearch, filterToQuery, filterFromQuery, issuesToCsv, dateBounds, numberBounds, ageLabel, isEmptyFilter } =
  await import('../src/lib/filters')
const listLib = await import('../src/lib/issueList')
const { rankBetween, rankForIndex, parseIssueKey, normaliseLabels, activityLine, issueAge, statusAge, formatAge } = await import('../src/lib/issues')
const { docTypeFromUrl, embedUrl } = await import('../src/lib/googleDocs')
const { storageName } = await import('../src/lib/attachments')
const { sanitizeHtml, mentionedIds, isBlankHtml } = await import('../src/lib/richText')
const { releaseNotes, notesText, releaseCountdown, draftNotesHtml, htmlToPlainText, releaseChoices, releaseApproval, approvalLabel } = await import('../src/lib/releases')
const { roleIn, can, assignable, canApprove } = await import('../src/lib/permissions')
const { suggestKey } = await import('../src/lib/projects')
const { matchesWords, titlePatterns, searchTodos, searchNotes, isShortcut, isPlainKey } = await import('../src/lib/search')
const { viewSearch } = await import('../src/lib/filters')
const todosLib = await import('../src/lib/todos')
const backlogLib = await import('../src/lib/worklog')
const cyclesLib = await import('../src/lib/cycles')
const boardFilterLib = await import('../src/lib/boardFilter')
const workflowLib = await import('../src/lib/workflow')
const tc = await import('../src/lib/testCases')
type Issue = import('../src/lib/types').Issue
type IssueEvent = import('../src/lib/types').IssueEvent
type Cycle = import('../src/lib/types').Cycle
type GoogleCalendarEvent = import('../src/lib/types').GoogleCalendarEvent
type Release = import('../src/lib/types').Release
type Todo = import('../src/lib/types').Todo
type ProjectStatus = import('../src/lib/types').ProjectStatus
type Field = import('../src/lib/types').Field
type ListedIssue = import('../src/lib/types').ListedIssue

const { check, done } = reporter()

const statuses: ProjectStatus[] = [
  { id: 'todo', project_id: 'p', name: 'To Do', category: 'todo', position: 0, column_id: null },
  { id: 'doing', project_id: 'p', name: 'Doing', category: 'in_progress', position: 1, column_id: null },
  { id: 'done', project_id: 'p', name: 'Done', category: 'done', position: 2, column_id: null },
]
const issue = (id: string, extra: Partial<Issue> = {}): Issue => ({
  id, project_id: 'p', number: 1, key: id.toUpperCase(), type_id: 't', status_id: 'todo', title: id, priority: 'medium',
  assignee_id: null, coassignee_ids: [], reporter_id: null, parent_id: null, place: 'worklog', cycle_id: null, release_id: null, story_points: null, start_date: null,
  due_date: null, labels: [], rank: 1, custom: {}, resolved_at: null, created_at: '2026-10-01T09:00:00', updated_at: '2026-10-01T09:00:00',
  flag_reason: null, flagged_by: null, flagged_at: null,
  active_since: null, status_since: '2026-10-01T09:00:00', ...extra,
})
let eid = 0
const ev = (issue_id: string, field: string, at: string, from: string | null, to: string | null, extra: Partial<IssueEvent> = {}): IssueEvent => ({
  id: `e${eid++}`, issue_id, project_id: 'p', actor_id: null, field, from_value: null, to_value: null, from_id: from, to_id: to,
  created_at: at, ...extra,
})

// ---------------- rebuilding the past ----------------
const a = issue('a', { cycle_id: 's', story_points: 5, status_id: 'done' })
const history = [
  ev('a', 'cycle', '2026-10-05T10:00:00', null, 's'),
  ev('a', 'status', '2026-10-08T15:00:00', 'todo', 'done'),
  ev('a', 'story_points', '2026-10-06T10:00:00', null, null, { from_value: '3', to_value: '5' }),
]
const before = stateAt(a, history, new Date('2026-10-04T12:00:00').getTime())
check('before it was planned, it was in no cycle, at 3 points', before.cycle_id === null && before.story_points === 3 && before.status_id === 'todo',
  JSON.stringify(before))
const mid = stateAt(a, history, new Date('2026-10-07T12:00:00').getTime())
check('mid-cycle: in the cycle, re-estimated, not done', mid.cycle_id === 's' && mid.story_points === 5 && mid.status_id === 'todo', JSON.stringify(mid))
check('after: done', stateAt(a, history, Date.now()).status_id === 'done')

// ---------------- burndown ----------------
const cycle0: Cycle = { id: 's', project_id: 'p', number: 1, name: 'S1', goal: '', state: 'current', start_date: '2026-10-05', end_date: '2026-10-09',
  started_at: '2026-10-05T12:00:00', completed_at: null, created_at: '2026-10-01T00:00:00' }
const b = issue('b', { cycle_id: 's', story_points: 3 })
const burn = burndown(cycle0, [a, b], [...history, ev('b', 'cycle', '2026-10-05T10:00:00', null, 's')], statuses, '2026-10-08', 'effort')
check('burndown starts from the scope committed at the start', burn[0].remaining === 6 && burn[0].ideal === 6, JSON.stringify(burn))
check('…rises when work is re-estimated mid-cycle', burn[1].remaining === 8, JSON.stringify(burn.map((p) => p.remaining)))
check('…and burns as work is done', burn[3].remaining === 3, JSON.stringify(burn.map((p) => p.remaining)))
check('…has no future values', burn[4].remaining === null)
check('…and an ideal line to zero', burn[4].ideal === 0)
check('a cycle with no estimates burns by issue count', unitFor([issue('x', { cycle_id: 's' })], []) === 'issues')

// ---------------- velocity and the cycle report ----------------
const closed = (id: string, completed_at: string): Cycle => ({ ...cycle0, id, state: 'past', completed_at })
const rows = [
  { cycle_id: 's1', issue_id: 'a', committed: true, points_at_start: 5, points_at_end: 5, completed: true },
  { cycle_id: 's1', issue_id: 'b', committed: true, points_at_start: 3, points_at_end: 3, completed: false },
  { cycle_id: 's1', issue_id: 'c', committed: false, points_at_start: null, points_at_end: 2, completed: true },
  { cycle_id: 's1', issue_id: 'd', committed: true, points_at_start: 1, points_at_end: null, completed: null },
  { cycle_id: 's0', issue_id: 'e', committed: true, points_at_start: 4, points_at_end: 4, completed: true },
]
const v = velocity([closed('s1', '2026-10-20T00:00:00'), closed('s0', '2026-10-06T00:00:00'), cycle0], rows)
check('velocity is per finished cycle, oldest first', v.map((x) => x.cycle.id).join() === 's0,s1')
check('…committed at the start against completed at the end', v[1].committed === 9 && v[1].completed === 7, JSON.stringify(v[1]))
const rep = cycleReport('s1', rows)
check('the cycle report sorts completed, not completed, added and removed',
  rep.completed.join() === 'a,c' && rep.notCompleted.join() === 'b' && rep.added.join() === 'c' && rep.removed.join() === 'd', JSON.stringify(rep))

// ---------------- created vs resolved, flow ----------------
const cr = createdVsResolved([
  issue('x', { created_at: '2026-10-19T10:00:00' }),
  issue('y', { created_at: '2026-10-20T10:00:00', resolved_at: '2026-10-21T10:00:00' }),
  issue('z', { created_at: '2026-01-01T10:00:00', resolved_at: '2026-10-21T11:00:00' }),
], 3, '2026-10-21')
check('created and resolved add up day by day', JSON.stringify(cr.map((p) => [p.created, p.resolved])) === '[[1,0],[2,0],[2,2]]', JSON.stringify(cr))

const flow = cumulativeFlow([a, b], history, statuses, 1, '2026-10-07')
check('cumulative flow counts by category as it was then', flow[0].todo === 2 && flow[0].done === 0, JSON.stringify(flow))


// ---------------- the calendar ----------------
const grid = monthGrid('2026-10')
check('a month grid is 6 weeks from the Monday before the 1st', grid.length === 42 && grid[0] === '2026-09-28' && grid[41] === '2026-11-08',
  `${grid[0]}..${grid[41]}`)
const meeting = (id: string, from: string, to: string, extra: Partial<GoogleCalendarEvent> = {}): GoogleCalendarEvent => ({
  id, title: id, all_day: false, start_date: null, end_date: null, starts_at: new Date(from).toISOString(), ends_at: new Date(to).toISOString(),
  url: null, meeting_url: null, location: null, description: null, organizer: null, attendees: [], ...extra })
const src = { isEpic: (i: Issue) => i.type_id === 'epic', typeColor: () => undefined, projects: [{ id: 'p', key: 'WEB' } as never] }
const epic = issue('E', { key: 'WEB-1', title: 'Launch', type_id: 'epic', start_date: '2026-10-30', due_date: '2026-11-03' })
const dueOnly = issue('D', { key: 'WEB-2', title: 'Pricing', due_date: '2026-11-04' })
const startOnly = issue('S', { key: 'WEB-3', title: 'Footer', start_date: '2026-11-05', resolved_at: '2026-11-06T00:00:00Z' })
const rel = { id: 'r', project_id: 'p', name: 'v1', release_date: '2026-11-10', status: 'released' } as Release
const archived = { ...rel, id: 'ra', status: 'archived' } as Release
const todo = { id: 't', title: 'Brief', due_on: '2026-11-02', done_at: null } as Todo
const items = calendarItems({ ...src, issues: [epic, dueOnly, startOnly], releases: [rel, archived], todos: [todo] }, '2026-11-01', '2026-11-30')
const kindOn = (d: string) => itemsOn(items, d).map((i) => i.kind).join()
check('an epic spans its start to its due date, even from the month before', kindOn('2026-11-01') === 'epic' && kindOn('2026-11-03') === 'epic' &&
  itemsOn(items, '2026-11-01')[0].title === 'WEB-1 Launch', items.map((i) => `${i.kind}:${i.startDay}`).join())
check('an issue with only a due date, or only a start, is on that one day', kindOn('2026-11-04') === 'issue' &&
  itemsOn(items, '2026-11-05')[0]?.issue?.id === 'S' && itemsOn(items, '2026-11-05')[0].done)
check('a release is on its date (released ones faded, archived ones gone); a todo on its due day',
  kindOn('2026-11-10') === 'release' && itemsOn(items, '2026-11-10')[0].done && kindOn('2026-11-02') === 'epic,todo', kindOn('2026-11-02'))
const late = meeting('Late call', '2026-11-05T23:00:00', '2026-11-06T00:00:00')
const gItems = calendarItems({ ...src, meetings: [late] }, '2026-11-01', '2026-11-30')
check('a meeting ending at midnight covers only its own day, and carries the meeting for its dialog', gItems.length === 1 &&
  gItems[0].kind === 'meeting' && gItems[0].startDay === '2026-11-05' && gItems[0].endDay === '2026-11-05' && gItems[0].meeting === late)
check('issues dated in a range: overlapping start–due, or one date inside it', datedWithin('2026-11-01', '2026-11-30') ===
  'and(start_date.lte.2026-11-30,due_date.gte.2026-11-01),and(start_date.is.null,due_date.gte.2026-11-01,due_date.lte.2026-11-30),' +
  'and(due_date.is.null,start_date.gte.2026-11-01,start_date.lte.2026-11-30)')
const morning = [meeting('Standup', '2026-11-11T09:00:00', '2026-11-11T09:15:00'), meeting('Review', '2026-11-11T11:00:00', '2026-11-11T12:00:00'),
  meeting('Holiday', '2026-11-11T00:00:00', '2026-11-12T00:00:00', { all_day: true, start_date: '2026-11-11', end_date: '2026-11-11' }),
  meeting('Tomorrow', '2026-11-12T09:00:00', '2026-11-12T10:00:00')]
const nowAt = (t: string) => currentMeeting(morning, new Date(`2026-11-11T${t}:00`))
check('the meeting now is the one under way', nowAt('09:05')?.meeting.id === 'Standup' && nowAt('09:05')?.live === true)
check('…else the next one today, never an all-day entry or tomorrow’s', nowAt('09:20')?.meeting.id === 'Review' && nowAt('09:20')?.live === false &&
  nowAt('12:30') === null)

check('a week runs Monday to Sunday', weekStart('2026-10-21') === '2026-10-19' && weekStart('2026-10-19') === '2026-10-19' &&
  weekStart('2026-10-25') === '2026-10-19' && weekDays('2026-10-25').at(-1) === '2026-10-25')
check('a week is named by its days, across months and years', weekLabel('2026-10-21') === 'Oct 19 – 25, 2026' &&
  weekLabel('2026-10-28') === 'Oct 26 – Nov 1, 2026' && weekLabel('2026-12-30') === 'Dec 28, 2026 – Jan 3, 2027',
  `${weekLabel('2026-10-21')} | ${weekLabel('2026-10-28')} | ${weekLabel('2026-12-30')}`)
const at = (day: string, time: string) => new Date(`${day}T${time}:00`)
const timed = (id: string, from: string, to: string, day = '2026-10-21', endDay = day) => ({
  id, kind: 'meeting' as const, title: id, startDay: day, endDay, startsAt: at(day, from), endsAt: at(endDay, to), color: '#000', done: false })
const blocks = timedBlocks([timed('a', '09:00', '10:00'), timed('b', '09:30', '11:00'), timed('c', '10:00', '10:30'), timed('d', '13:00', '13:05'),
  { ...timed('allday', '00:00', '00:00'), startsAt: null, endsAt: null }], '2026-10-21')
const blockOf = (id: string) => blocks.find((x) => x.item.id === id)!
check('timed items are placed by minutes from midnight; all-day ones are not', blocks.length === 4 && blockOf('a').start === 540 && blockOf('a').end === 600)
check('overlapping items share the width, each in the first free column', blockOf('a').col === 0 && blockOf('b').col === 1 && blockOf('c').col === 0 &&
  blockOf('a').cols === 2 && blockOf('b').cols === 2 && blockOf('c').cols === 2, JSON.stringify(blocks.map((x) => [x.item.id, x.col, x.cols])))
check('…and one on its own has the whole width; a short one is still tall enough to read', blockOf('d').cols === 1 && blockOf('d').end - blockOf('d').start === 20)
const overnight = timed('night', '22:00', '02:00', '2026-10-21', '2026-10-22')
check('an item past midnight is clipped to each day it touches', timedBlocks([overnight], '2026-10-21')[0]?.end === 1440 &&
  timedBlocks([overnight], '2026-10-22')[0]?.start === 0 && timedBlocks([overnight], '2026-10-22')[0]?.end === 120)

// ---------------- filters ----------------
const f = { ...EMPTY_FILTER, assignees: ['me', 'none'], labels: ['seo'], text: 'hero', due: 'overdue' as const }
const params = filterToSearch(f)
check('a filter round-trips through the URL', JSON.stringify(filterFromSearch(params)) === JSON.stringify(f), params.toString())
check('…carrying only what differs from empty', params.toString() === 'assignees=me%2Cnone&labels=seo&text=hero&due=overdue', params.toString())
check('a saved query that doesn’t fit is ignored, not trusted', JSON.stringify(filterFromQuery({ assignees: 'me', types: [1, 't'] as unknown as string[], sort: 'key' }))
  === JSON.stringify({ ...EMPTY_FILTER, types: ['t'], sort: 'key' }))
check('…nor an order there isn’t', filterFromQuery({ sort: 'toString' }).sort === 'updated')
check('filterToQuery is what saved filters store', JSON.stringify(filterToQuery(f)) === '{"assignees":["me","none"],"labels":["seo"],"text":"hero","due":"overdue"}')

const ctx = { me: 'p1', statuses, currentCycleIds: [] as string[], upcomingCycleIds: [] as string[], epicTypeIds: ['te'], fields: [] as Field[], today: '2026-10-21' }
const calls: string[] = []
const fake = new Proxy({}, {
  get: (_t, op: string) => (...args: unknown[]) => {
    calls.push(`${op}(${args.map((x) => JSON.stringify(x)).join(',')})`)
    return fake
  },
}) as Parameters<typeof applyFilter>[0]
applyFilter(fake, { ...f, categories: ['done'], places: ['current', 'worklog', 'c7'] }, { ...ctx, currentCycleIds: ['s9'] })
check('me and no owner become one or()', calls.includes('or("assignee_id.is.null,assignee_id.in.(p1)")'), calls.join(' '))
check('a category becomes its statuses', calls.includes('in("status_id",["done"])'), calls.join(' '))
check('places, the current cycles and a cycle become one or()', calls.includes('or("place.in.(worklog),cycle_id.in.(s9,c7)")'), calls.join(' '))
check('labels overlap', calls.includes('overlaps("labels",["seo"])'))
check('words are a web search', calls.includes('textSearch("search","hero",{"type":"websearch","config":"simple"})'))
check('overdue is due before today and unresolved', calls.includes('lte("due_date","2026-10-20")') && calls.includes('is("resolved_at",null)'))
check('sorted by recent change by default', calls.at(-1) === 'order("updated_at",{"ascending":false})')

const asked = (extra: Partial<typeof EMPTY_FILTER>, over: Partial<typeof ctx> = {}) => {
  calls.length = 0
  applyFilter(fake, { ...EMPTY_FILTER, ...extra }, { ...ctx, ...over })
  return calls.slice(0, -1).join(' ')
}
check('assignees are asked for apart from the owner', asked({ coassignees: ['me', 'p2'] }).includes('overlaps("coassignee_ids",["p1","p2"])') &&
  !calls.some((c) => c.includes('assignee_id"')), calls.join(' '))
check('…none of them, alone or with people', asked({ coassignees: ['none'] }).includes('eq("coassignee_ids","{}")') &&
  asked({ coassignees: ['none', 'p2'] }).includes('or("coassignee_ids.eq.{},coassignee_ids.ov.{p2}")'), calls.join(' '))
check('owner or assignee is either', asked({ involved: ['me', 'p2'] }).includes('or("assignee_id.in.(p1,p2),coassignee_ids.ov.{p1,p2}")'), calls.join(' '))
const cyclesNow = { currentCycleIds: ['s9'], upcomingCycleIds: ['s10', 't4'] }
check('the current and upcoming cycles are whichever they are today', asked({ cycles: ['current', 'upcoming'] }, cyclesNow) === 'in("cycle_id",["s9","s10","t4"])', calls)
check('…beside a cycle by id, or none', asked({ cycles: ['upcoming', 'c2', 'none'] }, cyclesNow) === 'or("cycle_id.is.null,cycle_id.in.(s10,t4,c2)")', calls)
check('…and with no such cycle anywhere, nothing is found', asked({ cycles: ['upcoming'] }) === 'in("cycle_id",["00000000-0000-0000-0000-000000000000"])', calls)
check('a cycle an old link had among its places is a cycle now', JSON.stringify(filterFromQuery({ places: ['current', 'c7'] }).cycles) === '["current","c7"]' &&
  !filterFromQuery({ places: ['current', 'c7'] }).places.length)
check('no epic leaves the epics themselves out', asked({ epics: ['none'] }) === 'is("epic_id",null) not("type_id","in","(te)")', calls)
check('…also beside an epic', asked({ epics: ['e1', 'none'] }) === 'or("epic_id.in.(e1),and(epic_id.is.null,type_id.not.in.(te))")', calls)
check('dates: presets, ranges and none', asked({ due: 'week' }) === 'gte("due_date","2026-10-21") lte("due_date","2026-10-28")' &&
  asked({ start: '2026-10-01..' }) === 'gte("start_date","2026-10-01")' && asked({ due: 'none' }) === 'is("due_date",null)', calls)
check('…instants by the viewer’s own days, the last one included', asked({ created: '2026-10-01..2026-10-02' }) ===
  `gte("created_at","${new Date('2026-10-01T00:00:00').toISOString()}") lt("created_at","${new Date('2026-10-03T00:00:00').toISOString()}")`, calls)
check('…and one that makes no sense is any', asked({ created: 'soon', due: '..', points: 'many' }) === '' && dateBounds('..', '2026-10-21') === null)
check('effort: a range or none', asked({ points: '2..5' }) === 'gte("story_points",2) lte("story_points",5)' && asked({ points: 'none' }) === 'is("story_points",null)' &&
  numberBounds('..0.5')?.max === 0.5, calls)

{
  const midnight = (day: string) => JSON.stringify(new Date(`${day}T00:00:00`).toISOString())
  check('an age: open work, counted back by the viewer’s own days', asked({ statusAge: '7..' }) ===
    `is("resolved_at",null) lt("status_since",${midnight('2026-10-15')})`, calls)
  check('…between two', asked({ age: '3..7' }) ===
    `is("resolved_at",null) gte("active_since",${midnight('2026-10-14')}) lt("active_since",${midnight('2026-10-19')})`, calls)
  check('…none yet', asked({ age: 'none' }) === 'is("resolved_at",null) is("active_since",null)', calls)
  check('…and one that makes no sense is any', asked({ age: 'old', statusAge: '..' }) === '')
  check('…however long is asked', asked({ age: '99999999999..' }).includes('lt("active_since"'), calls)
  check('an age filter in words', ['7..', '..3', '2..5', '4..4', 'none'].map((s) => ageLabel(s, 'No age yet')).join() === '7+ days,Up to 3 days,2 – 5 days,4 days,No age yet')
  const aged = issue('a', { active_since: '2026-10-09T23:59:00', status_since: '2026-10-20T23:59:00' })
  check('an issue’s ages, in calendar days', issueAge(aged, '2026-10-21') === 12 && statusAge(aged, '2026-10-21') === 1)
  check('…none before it’s on the Board or in a cycle, nor once done', issueAge({ ...aged, active_since: null }) === null &&
    issueAge({ ...aged, resolved_at: '2026-10-21T00:00:00' }) === null && statusAge({ ...aged, resolved_at: '2026-10-21T00:00:00' }) === null)
  check('…in words', [null, 0, 1, 12].map(formatAge).join() === ',Today,1 day,12 days')
}

const customField = (id: string, kind: Field['kind'], extra: Partial<Field> = {}): Field =>
  ({ id, project_id: 'p', name: id, kind, options: [], issue_type_ids: null, required: false, position: 0, ...extra })
const fields = [customField('f-sel', 'select', { options: ['Low', 'High, really'] }), customField('f-multi', 'multi_select'), customField('f-num', 'number'),
  customField('f-date', 'date'), customField('f-text', 'text'), customField('f-user', 'user'), customField('f-tick', 'checkbox')]
const custom = (id: string, ...values: string[]) => asked({ custom: { [id]: values } }, { fields })
check('a custom choice, its commas its own, or no value', custom('f-sel', 'High, really', '__none') ===
  `or(${JSON.stringify('custom->>f-sel.in.("High, really"),custom->>f-sel.is.null')})`, calls)
check('…any of a multi-select’s', custom('f-multi', 'a', 'b"c') ===
  `or(${JSON.stringify('custom->f-multi.cs."[\\"a\\"]",custom->f-multi.cs."[\\"b\\\\\\"c\\"]"')})`, calls)
check('…a number’s range, both ends', custom('f-num', '2..5') === 'or("custom->f-num.gte.2") or("custom->f-num.lte.5")', calls)
check('…a date’s', custom('f-date', '7d') === 'or("custom->>f-date.gte.2026-10-14") or("custom->>f-date.lte.2026-10-21")', calls)
check('…words, taken literally', custom('f-text', '50%') === `or(${JSON.stringify('custom->>f-text.ilike."%50\\\\%%"')})`, calls)
check('…a person, you as you', custom('f-user', 'me') === `or(${JSON.stringify('custom->>f-user.in.("p1")')})`, calls)
check('…a tick; not ticked is also never ticked', custom('f-tick', 'yes') === 'or("custom->>f-tick.eq.true")' &&
  custom('f-tick', 'no') === 'or("custom->>f-tick.is.null,custom->>f-tick.eq.false")' && custom('f-tick', 'yes', 'no') === '', calls)
check('a custom field deleted since is ignored', custom('gone', 'x') === '', calls)
{
  const view = { ...EMPTY_FILTER, cycles: ['current'], custom: { 'f-sel': ['High, really', 'back\\slash'], 'f-num': ['2..'] }, group: 'cf.f-sel', columns: ['status', 'cf.f-num'] }
  check('custom fields, grouping and columns travel in the address, commas and all',
    JSON.stringify(filterToQuery(filterFromSearch(filterToSearch(view)))) === JSON.stringify(filterToQuery(view)), filterToSearch(view).toString())
  check('…and in a saved filter', JSON.stringify(filterToQuery(filterFromQuery(filterToQuery(view)))) === JSON.stringify(filterToQuery(view)))
  check('…clearing leaves nothing of them behind', filterToSearch(EMPTY_FILTER, filterToSearch(view)).toString() === '')
  check('how it’s shown isn’t what it finds', isEmptyFilter({ ...EMPTY_FILTER, group: 'type', columns: ['due'], sort: 'due' }) && !isEmptyFilter(view))
}

// ---------------- the list: columns and groups ----------------
{
  const { groupIssues, shownColumns, columnsFor, columnText, withProjects, defaultColumns } = listLib
  const byId = <T extends { id: string }>(rows: T[]) => (id: string | null) => rows.find((r) => r.id === id)
  const people = [{ id: 'p1', full_name: 'Zed' }, { id: 'p2', full_name: 'Abe' }] as import('../src/lib/types').Profile[]
  const types = [{ id: 'te', name: 'Epic', level: 'epic' }, { id: 't', name: 'Task', level: 'standard' }] as import('../src/lib/types').IssueType[]
  const all: ProjectStatus[] = [...statuses, { ...statuses[1], id: 'doing-2', project_id: 'q', name: 'doing', position: 4 }]
  const cyc = (id: string, state: Cycle['state'], start_date: string) => ({ id, project_id: 'p', name: id, state, start_date }) as Cycle
  const epic = { id: 'e1', key: 'P-9', title: 'Launch', project_id: 'p' }
  const look: import('../src/lib/issueList').ListLookups = {
    issueTypes: types, typeById: byId(types), statusById: byId(all), profileById: byId(people),
    projectById: byId([{ id: 'p', name: 'Pea' }, { id: 'q', name: 'Queue' }] as import('../src/lib/types').Project[]),
    cycles: new Map([cyc('Old', 'past', '2026-09-01'), cyc('Older', 'past', '2026-08-01'), cyc('Now', 'current', '2026-10-14'), cyc('Next', 'upcoming', '2026-10-28')].map((c) => [c.id, c])),
    releases: new Map([{ id: 'r2', project_id: 'p', name: 'v2', release_date: '2026-12-01' }, { id: 'r1', project_id: 'q', name: 'v1', release_date: '2026-11-01' }].map((r) => [r.id, r as Release])),
    epics: new Map([['e1', epic]]), parents: new Map(), fields: new Map(fields.map((x) => [x.id, x])),
  }
  const li = (id: string, extra: Partial<ListedIssue> = {}): ListedIssue => ({ ...issue(id, extra), epic_id: null, ...extra })
  const groups = (g: string, ...issues: ListedIssue[]) => groupIssues(issues, g, look).map((x) => `${x.label}:${x.issues.map((i) => i.id).join('+')}`).join(' | ')
  const is = (name: string, got: string, want: string) => check(name, got === want, got)
  is('by owner: by name, no owner last', groups('assignee', li('a'), li('b', { assignee_id: 'p1' }), li('c', { assignee_id: 'p2' })), 'Abe:c | Zed:b | No owner:a')
  is('by assignee: under each of them', groups('coassignees', li('a'), li('b', { coassignee_ids: ['p1', 'p2'] }), li('c', { assignee_id: 'p1', coassignee_ids: ['p2'] })), 'Abe:b+c | Zed:b | No assignees:a')
  is('by status: waiting work first, projects’ same status together',
    groups('status', li('a', { place: 'board', status_id: 'done' }), li('b', { place: 'board', status_id: 'doing' }), li('c', { place: 'board', status_id: 'doing-2', project_id: 'q' }), li('d')),
    'Worklog:d | Doing:b+c | Done:a')
  is('by priority: highest first', groups('priority', li('a', { priority: 'low' }), li('b', { priority: 'highest' })), 'Highest:b | Low:a')
  is('by cycle: current, upcoming, then past ones, latest first', groups('cycle', li('a'), li('b', { cycle_id: 'Older' }), li('c', { cycle_id: 'Next' }), li('d', { cycle_id: 'Old' }), li('e', { cycle_id: 'Now' })),
    'Now (current):e | Next (upcoming):c | Old:d | Older:b | Not in a cycle:a')
  is('by release: by date, named with its project when there are several', groups('release', li('a', { release_id: 'r2' }), li('b', { release_id: 'r1', project_id: 'q' }), li('c')), 'v1 · Queue:b | v2 · Pea:a | No release:c')
  is('by epic: the epic in its own group', groups('epic', li('a', { epic_id: 'e1' }), li('b'), li('e1', { type_id: 'te', key: 'P-9', title: 'Launch' })), 'P-9 Launch:a+e1 | No epic:b')
  is('by effort: as numbers', groups('points', li('a', { story_points: 13 }), li('b', { story_points: 2 }), li('c'), li('d', { story_points: 1 })), '1 effort:d | 2 effort:b | 13 effort:a | No estimate:c')
  is('by type: in the workspace’s order', groups('type', li('a'), li('b', { type_id: 'te' })), 'Epic:b | Task:a')
  is('by a custom choice: in its options’ order', groups('cf.f-sel', li('a', { custom: { 'f-sel': 'High, really' } }), li('b', { custom: { 'f-sel': 'Low' } }), li('c')), 'Low:b | High, really:a | No f-sel:c')
  is('…several at once: in each', groups('cf.f-multi', li('a', { custom: { 'f-multi': ['x', 'y'] } }), li('b', { custom: { 'f-multi': ['y'] } })), 'x:a | y:a+b')
  is('…a tick, a number', `${groups('cf.f-tick', li('a'), li('b', { custom: { 'f-tick': true } }))} ${groups('cf.f-num', li('a', { custom: { 'f-num': 10 } }), li('b', { custom: { 'f-num': 9 } }))}`, 'Yes:b | No:a 9:b | 10:a')
  check('a group adds up its effort', groupIssues([li('a', { story_points: 2 }), li('b', { story_points: 3 })], 'type', look)[0].points === 5)

  is('columns: the usual ones, a single project’s name left out', defaultColumns(true).join(), 'status,assignee,priority,points,due,updated')
  is('…chosen ones in their usual order, custom fields last, unknown ones dropped', shownColumns(['cf.f-num', 'due', 'cf.gone', 'status'], false, look.fields).join(), 'status,due,cf.f-num')
  is('…none at all is a choice', shownColumns(columnsFor([], false), false, look.fields).join(), '')
  is('…and the usual ones aren’t', columnsFor([...defaultColumns(false)].reverse(), false).join(), '')
  is('a cell in words', ['epic', 'status', 'cycle', 'cf.f-multi', 'cf.f-user', 'cf.f-tick'].map((c) =>
    columnText(c, li('a', { epic_id: 'e1', cycle_id: 'Now', custom: { 'f-multi': ['x', 'y'], 'f-user': 'p2' } }), look)).join('/'), 'P-9 Launch/Worklog/Now/x, y/Abe/')
  const narrowed = withProjects({ ...EMPTY_FILTER, statuses: ['doing', 'doing-2', 'done'], cycles: ['current', 'Now'], releases: ['r1', 'r2', 'none'], custom: { 'f-num': ['1..'] }, group: 'cf.f-num' }, ['q'], look, all)
  is('other projects: what was the old ones’ goes', JSON.stringify([narrowed.statuses, narrowed.cycles, narrowed.releases, narrowed.custom, narrowed.group]), '[["doing-2"],["current"],["r1","none"],{},""]')
  is('…and a status stays chosen by name in those added', JSON.stringify(withProjects({ ...EMPTY_FILTER, statuses: ['doing-2'] }, [], look, all).statuses), '["doing","doing-2"]')
}
check('…and in the address', filterFromSearch(new URLSearchParams('flagged=yes')).flagged === 'yes' &&
  filterToSearch({ ...EMPTY_FILTER, flagged: 'no' }).toString() === 'flagged=no')
check('CSV quotes values and defuses formulas', issuesToCsv([{ A: '=1+1', B: 'say "hi"', C: null }]) === '"A","B","C"\r\n"\'=1+1","say ""hi""",""')

// ---------------- ranks and keys ----------------
check('a rank between two neighbours is their midpoint', rankBetween(1024, 2048) === 1536)
check('…the top goes before the first, the end after the last', rankBetween(null, 1024) === 0 && rankBetween(2048, null) === 3072)
check('…and neighbours too close to split ask for a rerank', rankBetween(1, 1 + 1e-9) === null)
const col = [issue('x', { rank: 1024 }), issue('y', { rank: 2048 }), issue('z', { rank: 3072 })]
check('moving to an index ignores where it was', rankForIndex(col, 0, 'z') === 0 && rankForIndex(col, 1, 'x') === 2560)
check('issue keys parse, any case', JSON.stringify(parseIssueKey(' web-12 ')) === '{"projectKey":"WEB","number":12}' && parseIssueKey('hello') === null)
check('labels are stored lower-case, hyphenated, unique', JSON.stringify(normaliseLabels([' Front End ', 'front-end', 'SEO', ''])) === '["front-end","seo"]')
check('a project key is suggested from its name', suggestKey('Mobile App') === 'MA' && suggestKey('Website') === 'WEBS' && suggestKey('2nd Brain') === 'B')

// ---------------- access mirror ----------------
const people = { admin: { id: 'a', app_role: 'admin', active: true }, m: { id: 'm', app_role: 'member', active: true }, gone: { id: 'g', app_role: 'member', active: false } }
const proj = (visibility: 'open' | 'private', archived_at: string | null = null) => ({ id: 'p', visibility, archived_at }) as never
const mem = [{ project_id: 'p', profile_id: 'm', role: 'member' as const }, { project_id: 'p', profile_id: 'g', role: 'admin' as const }]
check('roleIn mirrors role_in_project',
  roleIn(proj('private'), people.admin as never, []) === 'admin' && roleIn(proj('private'), people.m as never, mem) === 'member' &&
  roleIn(proj('private'), people.m as never, []) === null && roleIn(proj('open'), people.m as never, []) === 'viewer' &&
  roleIn(proj('private', 'x'), people.m as never, mem) === 'viewer' && roleIn(proj('private'), people.gone as never, mem) === null)
check('the four project roles: admins set up, managers release, members edit, viewers read',
  can.manageProject('admin') && !can.manageProject('manager') &&
  can.manageReleases('manager') && can.deleteIssues('manager') && !can.manageReleases('member') && !can.deleteIssues('member') &&
  can.editIssues('member') && can.editIssues('manager') && !can.editIssues('viewer') && can.comment('viewer'))
const [mine, theirs] = [people.m.id, 'someone-else']
const commenter = people.m as never
check('a comment is open for a while: its author edits it, its author or a manager deletes it',
  can.editComment(mine, commenter, 'member', true) && !can.editComment(theirs, commenter, 'manager', true) &&
  can.deleteComment(mine, commenter, 'member', true) && can.deleteComment(theirs, commenter, 'manager', true) &&
  !can.deleteComment(theirs, commenter, 'member', true))
check('…then only an admin does, anyone’s',
  !can.editComment(mine, commenter, 'manager', false) && !can.deleteComment(mine, commenter, 'manager', false) &&
  can.editComment(theirs, commenter, 'admin', false) && can.deleteComment(theirs, commenter, 'admin', false))
const team = [
  { id: 'mg', app_role: 'member', active: true }, { id: 'v', app_role: 'member', active: true }, { id: 'out', app_role: 'member', active: true },
] as never[]
const teamRoles = [{ project_id: 'p', profile_id: 'mg', role: 'manager' as const }, { project_id: 'p', profile_id: 'v', role: 'viewer' as const }]
check('managers are assigned like members; viewers approve but aren\'t assigned',
  assignable(proj('private'), team, teamRoles).map((p) => p.id).join() === 'mg' &&
  canApprove(proj('private'), team, teamRoles).map((p) => p.id).join() === 'mg,v')

// ---------------- Google links ----------------
check('Google links are recognised by kind', docTypeFromUrl('https://docs.google.com/spreadsheets/d/abc/edit') === 'spreadsheet' &&
  docTypeFromUrl('https://drive.google.com/drive/folders/xyz') === 'folder' && docTypeFromUrl('https://evil.example/docs.google.com') === null &&
  docTypeFromUrl('http://docs.google.com/document/d/a') === null)
check('…and previewed through /preview', embedUrl('https://docs.google.com/document/d/abc_123/edit#heading=h') === 'https://docs.google.com/document/d/abc_123/preview' &&
  embedUrl('https://drive.google.com/drive/folders/xyz') === null)

check('a file name becomes a safe storage key', storageName('Screen Shot (2).png') === 'Screen_Shot_2_.png' &&
  storageName('../../etc/passwd') === 'etc_passwd' && storageName('صورة.jpg') === 'jpg' && storageName('') === 'file',
  [storageName('Screen Shot (2).png'), storageName('../../etc/passwd'), storageName('صورة.jpg')].join())

// ---------------- rich text ----------------
const dirty = '<p onclick="x()">Hi <span data-type="mention" data-id="11111111-1111-1111-1111-111111111111" data-label="Sara" class="mention">@Sara</span>' +
  '<span data-id="22222222-2222-2222-2222-222222222222">sneaky</span><script>alert(1)</script><img src=x onerror=y></p>'
const clean = sanitizeHtml(dirty)
check('sanitising keeps mentions', clean.includes('data-type="mention"') && clean.includes('data-id="11111111-1111-1111-1111-111111111111"'), clean)
check('…drops scripts, handlers and images', !/script|onclick|onerror|<img/.test(clean), clean)
check('…and data-ids on anything but a mention', !clean.includes('22222222'), clean)
const table = sanitizeHtml('<table style="min-width: 75px"><colgroup><col style="min-width: 25px"></colgroup><tbody>' +
  '<tr><th><p>Env</p></th><th colspan="2" onclick="x()"><p>URL</p></th></tr><tr><td><p>prod</p></td><td rowspan="1"><p>a</p></td></tr></tbody></table>')
check('…keeps tables, with their cell spans', /<table><colgroup><col><\/colgroup><tbody><tr><th><p>Env<\/p><\/th><th colspan="2"><p>URL/.test(table) &&
  table.includes('rowspan="1"'), table)
check('…without the editor\'s inline widths or handlers', !/style|onclick/.test(table), table)
check('a table of empty cells is blank', isBlankHtml('<table><tbody><tr><td><p></p></td></tr></tbody></table>'))
check('mentions are read from editor HTML', JSON.stringify(mentionedIds(clean)) === '["11111111-1111-1111-1111-111111111111"]')
check('blank editor HTML is blank', isBlankHtml('<p></p>') && isBlankHtml('<p>&nbsp;</p>') && !isBlankHtml(clean))

// ---------------- release notes ----------------
const types = [
  { id: 'story', name: 'Story', level: 'standard', icon: 'story', color: '', archived: false },
  { id: 'bug', name: 'Bug', level: 'standard', icon: 'bug', color: '', archived: false },
  { id: 'sub', name: 'Sub-task', level: 'subtask', icon: 'subtask', color: '', archived: false },
] as never
const notes = releaseNotes([
  issue('n1', { type_id: 'bug', status_id: 'done', key: 'W-2', number: 2, title: 'Broken link' }),
  issue('n2', { type_id: 'story', status_id: 'done', key: 'W-1', number: 1, title: 'Hero' }),
  issue('n3', { type_id: 'sub', status_id: 'done', key: 'W-3', number: 3 }),
  issue('n4', { type_id: 'story', status_id: 'todo', key: 'W-4', number: 4 }),
], types, statuses)
check('release notes: stories first, then fixes; sub-tasks roll up; unfinished left out',
  notes.sections.map((s) => s.title).join() === 'New and changed,Bug fixes' && notes.unfinished.length === 1, JSON.stringify(notes.sections.map((s) => s.title)))
const drafted = draftNotesHtml(notes.sections)
check('…drafted as headings and lists to write the notes from',
  drafted === '<h2>New and changed</h2><ul><li><p>W-1 Hero</p></li></ul><h2>Bug fixes</h2><ul><li><p>W-2 Broken link</p></li></ul>', drafted)
check('the written notes as plain text to paste, internal description left out',
  notesText('Site', { name: 'v1', release_date: '2026-11-10', description: 'internal', notes: `<p>Faster pages.</p>${drafted}` } as never) ===
  'Site v1 — Nov 10, 2026\n\nFaster pages.\n\nNew and changed\n• W-1 Hero\n\nBug fixes\n• W-2 Broken link',
  notesText('Site', { name: 'v1', release_date: '2026-11-10', description: 'internal', notes: `<p>Faster pages.</p>${drafted}` } as never))
check('…keeping numbered and nested lists', htmlToPlainText('<ol><li><p>One</p><ul><li><p>Inner</p></li></ul></li><li><p>Two</p></li></ol>') ===
  '1. One\n  • Inner\n2. Two', htmlToPlainText('<ol><li><p>One</p><ul><li><p>Inner</p></li></ul></li><li><p>Two</p></li></ol>'))

// ---------------- a release's approval ----------------
const unrel = { status: 'unreleased' } as const
const ap = (...d: ('approved' | 'rejected' | null)[]) => d.map((decision) => ({ decision }))
check('a release with no approvers needs no approval and can go', releaseApproval(unrel, []).state === 'none' &&
  releaseApproval(unrel, []).cleared && !releaseApproval(unrel, []).locked)
check('…with some still to decide it waits, unlocked', releaseApproval(unrel, ap('approved', null)).state === 'pending' &&
  !releaseApproval(unrel, ap('approved', null)).cleared && approvalLabel(releaseApproval(unrel, ap('approved', null))) === 'Awaiting approval (1 of 2)')
check('…one rejection rejects it', releaseApproval(unrel, ap('approved', 'rejected')).state === 'rejected' &&
  !releaseApproval(unrel, ap('approved', 'rejected')).cleared)
check('…all approved: cleared and locked', releaseApproval(unrel, ap('approved', 'approved')).locked &&
  releaseApproval(unrel, ap('approved', 'approved')).cleared)
check('…and once released, no longer locked', !releaseApproval({ status: 'released' }, ap('approved')).locked)

// ---------------- the releases an issue is offered ----------------
const madeRelease = (id: string, status: string, day: string) => ({ id, status, release_date: day, released_at: status === 'unreleased' ? null : `${day}T10:00:00Z` }) as never
const rels = [madeRelease('old', 'released', '2026-08-01'), madeRelease('new', 'released', '2026-09-01'), madeRelease('gone', 'archived', '2026-07-01'), madeRelease('open', 'unreleased', '2026-10-30')]
const offers = (chosen: string | null, shown = false, from = rels) => {
  const c = releaseChoices(from, chosen, shown)
  return `${c.offered.map((r) => r.id).join()}|${c.past.map((r) => r.id).join()}`
}
check('an issue is offered the open releases, the past ones apart, latest first', offers(null) === 'open|new,old', offers(null))
check('…its own past release with the open ones until the past ones show', offers('old') === 'open,old|new,old' && offers('old', true) === 'open|new,old')
check('…its own archived one always, no other', offers('gone') === 'open,gone|new,old' && offers('gone', true) === 'open,gone|new,old')
check('…and no past ones when the only one is its own', offers('old', false, [rels[0], rels[3]]) === 'open,old|')

// ---------------- a release's days left ----------------
const relRow = (extra: object) => ({ status: 'unreleased', release_date: '2026-10-30', released_at: null, ...extra }) as never
const due = (extra: object, today = '2026-10-21') => releaseCountdown(relRow(extra), today)
check('a release counts the days left to its date', due({})?.text.startsWith('9 days left') && due({})?.tone === 'later', JSON.stringify(due({})))
check('…three or fewer are soon', due({}, '2026-10-29')?.text.startsWith('1 day left') && due({}, '2026-10-27')?.tone === 'soon')
check('…its day says due today', due({}, '2026-10-30')?.text.startsWith('Due today') && due({}, '2026-10-30')?.tone === 'soon')
check('…past it, how late', due({}, '2026-11-01')?.text.startsWith('2 days late') && due({}, '2026-10-31')?.text.startsWith('1 day late') &&
  due({}, '2026-11-01')?.tone === 'overdue')
check('…released says so; no date or archived says nothing', due({ status: 'released', released_at: '2026-10-28T10:00:00Z' })?.tone === 'done' &&
  due({ release_date: null }) === null && due({ status: 'archived' }) === null)

// ---------------- notes ----------------
const { matchesNote, noteFilterFromParams, noteFilterToParams, noteHeading, meetingLabel, EMPTY_NOTE_FILTER } = await import('../src/lib/notes')
type NoteRow = import('../src/lib/notes').NoteRow
const aNote = (extra: Partial<NoteRow>): NoteRow => ({ id: 'n', owner_id: 'me', title: '', body: '', color: 'yellow', label_ids: [],
  project_id: null, pinned: false, meeting_id: null, meeting_title: null, meeting_on: null, archived_at: null, created_at: '', updated_at: '', ...extra })
const noteCtx = { labels: new Map([['l1', { id: 'l1', owner_id: 'me', name: 'Clients', created_at: '' }]]),
  projectName: (id: string | null) => (id === 'pw' ? 'Website' : undefined) }
const match = (n: NoteRow, f: Partial<typeof EMPTY_NOTE_FILTER>) => matchesNote(n, { ...EMPTY_NOTE_FILTER, ...f }, noteCtx)
const n1 = aNote({ title: 'Call', body: 'Ask about Pricing', label_ids: ['l1', 'gone'], project_id: 'pw', meeting_id: 'g', meeting_title: 'Standup',
  meeting_on: '2026-10-21' })
check('note search: every word, any case, across text, labels, project and meeting',
  match(n1, { text: 'pricing CLIENTS website standup' }) && !match(n1, { text: 'pricing invoices' }))
check('note filters: label, no label (ignoring removed ones), colour, project',
  match(n1, { label: 'l1' }) && !match(n1, { label: 'none' }) && match(aNote({ label_ids: ['gone'] }), { label: 'none' }) &&
  !match(n1, { color: 'blue' }) && match(n1, { project: 'pw' }) && !match(n1, { project: 'other' }))
const archivedNote = aNote({ body: 'Old', archived_at: '2026-10-22T00:00:00Z' })
check('archived notes are only in the archive, which holds nothing else',
  !match(archivedNote, {}) && match(archivedNote, { archived: true, text: 'old' }) && !match(n1, { archived: true }))
check('the archive is in the address', noteFilterToParams({ ...EMPTY_NOTE_FILTER, archived: true }).toString() === 'archived=1' &&
  noteFilterFromParams(new URLSearchParams('archived=1')).archived)
const parsed = noteFilterFromParams(new URLSearchParams('q=a+b&label=l1&color=neon&project=pw'))
check('note filters in the address drop a colour that doesn’t exist, and round-trip',
  parsed.color === '' && parsed.text === 'a b' && noteFilterToParams(parsed).toString() === 'q=a+b&label=l1&project=pw')
check('a note without a title is headed by its first line', noteHeading({ title: ' ', body: '\nFirst\nSecond' }) === 'First')
check('a note on a meeting names it and its day', meetingLabel(n1) === 'Standup · Oct 21' &&
  meetingLabel({ meeting_title: 'Standup', meeting_on: null }) === 'Standup')
const { byPinnedThenRecent } = await import('../src/lib/notes')
const sorted = [aNote({ id: 'old-pin', pinned: true, updated_at: '2026-10-01' }), aNote({ id: 'new', updated_at: '2026-10-09' }),
  aNote({ id: 'new-pin', pinned: true, updated_at: '2026-10-05' })].sort(byPinnedThenRecent).map((n) => n.id)
check('pinned notes come first, then the latest edited', sorted.join() === 'new-pin,old-pin,new', sorted.join())

// ---------------- search ----------------
check('a title is searched for each word typed, taken literally', titlePatterns(' Veh  50%_a ').join() === '%veh%,%50\\%\\_a%', titlePatterns(' Veh  50%_a ').join())
check('every word must match, in any of the texts, ignoring case', matchesWords('hero PHOTO', 'Choose the hero', 'a photo') &&
  !matchesWords('hero video', 'Choose the hero photo') && !matchesWords('  ', 'anything'))
const todoHit = (title: string, extra: Record<string, unknown> = {}) =>
  ({ title, notes: '', due_on: null, done_at: null, position: 0, ...extra }) as { title: string; notes: string; due_on: string | null; done_at: string | null; position: number }
const todoOrder = searchTodos([
  todoHit('Old photo', { done_at: '2026-10-01T00:00:00Z' }),
  todoHit('Book the photographer', { due_on: '2026-10-25' }),
  todoHit('Photo for the hero', { due_on: '2026-10-30' }),
  todoHit('Unrelated'),
], 'photo').map((t) => t.title)
check('todos: open ones first, a title starting with the words first, then soonest due; done last',
  todoOrder.join() === 'Photo for the hero,Book the photographer,Old photo', todoOrder.join())
check('…at most a few', searchTodos(Array.from({ length: 9 }, (_, i) => todoHit(`Photo ${i}`)), 'photo').length === 5)
const noteOrder = searchNotes([
  { title: '', body: 'pricing ideas', updated_at: '2026-10-02' },
  { title: 'Plan', body: 'Pricing first', updated_at: '2026-10-05' },
], 'pricing').map((n) => n.title || n.body)
check('notes: by title or text, a heading starting with the words first', noteOrder.join() === 'pricing ideas,Plan', noteOrder.join())
const key = (k: string, mods: Partial<KeyboardEvent>) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods })
check('Cmd or Ctrl with the letter is a shortcut; the letter alone, or with Shift, is not',
  isShortcut(key('s', { metaKey: true }), 's') && isShortcut(key('K', { ctrlKey: true }), 'k') &&
  !isShortcut(key('s', {}), 's') && !isShortcut(key('s', { metaKey: true, shiftKey: true }), 's'))

// ---------------- todo views ----------------
{
  const { inView, weekEnd, groupOpen, dueLabel, duePresets, parseSmartViews, openCount, defaultDue } = todosLib
  type TodoRow = import('../src/lib/todos').TodoRow
  const WED = '2026-10-21'
  const td = (id: string, due_on: string | null, list: string | null = null, done = false) =>
    ({ id, title: id, due_on, done_at: done ? '2026-10-20T10:00:00Z' : null, position: 0, list_id: list, assignee_id: null, owner_id: 'me' }) as unknown as TodoRow
  const all = [td('late', '2026-10-19', 'work'), td('now', WED), td('tmrw', '2026-10-22', 'work'), td('sun', '2026-10-25'),
    td('mon', '2026-10-26'), td('none', null), td('lateDone', '2026-10-19', null, true)]
  const ids = (view: string) => all.filter((t) => inView(t, view, WED, 'me')).map((t) => t.id).join()
  check('a week ends on Sunday (weeks start on Monday)', weekEnd(WED) === '2026-10-25' && weekEnd('2026-10-25') === '2026-10-25' &&
    weekEnd('2026-10-26') === '2026-11-01')
  check('the Inbox holds what’s on no list; a list, what’s on it', ids('inbox') === 'now,sun,mon,none,lateDone' && ids('work') === 'late,tmrw')
  check('Today: due today and overdue (not overdue ones done)', ids('today') === 'late,now', ids('today'))
  check('Tomorrow: due tomorrow', ids('tomorrow') === 'tmrw')
  check('This week: overdue and through Sunday', ids('week') === 'late,now,tmrw,sun', ids('week'))
  check('counts are of open todos', openCount(all, 'inbox', WED, 'me') === 4)
  const theirs = { ...td('theirs', WED, 'work'), assignee_id: 'omar' }
  check('what a shared list has assigned to someone else is on the list, not in your Today',
    inView(theirs, 'work', WED, 'me') && !inView(theirs, 'today', WED, 'me') && inView(theirs, 'today', WED, 'omar') &&
    inView({ ...theirs, assignee_id: 'me' }, 'week', WED, 'me'))
  check('a new todo in Today or This week is due today, in Tomorrow tomorrow, in a list undated',
    defaultDue('today', WED) === WED && defaultDue('week', WED) === WED && defaultDue('tomorrow', WED) === '2026-10-22' && defaultDue('work', WED) === '')
  const open = all.filter((t) => !t.done_at)
  check('a list groups by Overdue, Today, Upcoming and No date',
    groupOpen(open, 'inbox', WED).map((g) => `${g.key}:${g.rows.length}`).join() === 'overdue:1,today:1,upcoming:3,none:1')
  check('…This week by day, empty days dropped',
    groupOpen(open.filter((t) => inView(t, 'week', WED, 'me')), 'week', WED).map((g) => g.label).join() === 'Overdue,Today,Tomorrow,Sunday, Oct 25',
    groupOpen(open.filter((t) => inView(t, 'week', WED, 'me')), 'week', WED).map((g) => g.label).join())
  check('due days read as words close by', dueLabel(WED, WED) === 'Today' && dueLabel('2026-10-22', WED) === 'Tomorrow' &&
    dueLabel('2026-10-20', WED) === 'Yesterday' && dueLabel('2026-10-24', WED) === 'Saturday' && dueLabel('2026-11-30', WED) === 'Nov 30')
  check('quick picks: today, tomorrow, Saturday, next Monday', duePresets(WED).map((p) => p.date).join() === '2026-10-21,2026-10-22,2026-10-24,2026-10-26')
  check('…without repeats (on a Saturday, the weekend is today)', duePresets('2026-10-24').map((p) => p.label).join() === 'Today,Tomorrow,Next week')
  check('smart views shown: all at first, then as chosen, unknown ones ignored',
    parseSmartViews(null).join() === 'today,tomorrow,week' && parseSmartViews('').join() === '' && parseSmartViews('week,bogus').join() === 'week')
}

// ---------------- pinned views and recent activity ----------------
check('a saved filter and the address showing it are the same view, whatever the order or extras',
  viewSearch({ assignees: ['me'], resolution: 'unresolved' }) === viewSearch(new URLSearchParams('resolution=unresolved&issue=WEB-1&assignees=me')))
check('…and different filters are different views',
  viewSearch({ assignees: ['me'] }) !== viewSearch(new URLSearchParams('assignees=me&resolution=unresolved')))
check('the last thing done to an issue, in words',
  activityLine({ kind: 'comment', field: null, to_value: null }) === 'commented' &&
  activityLine({ kind: 'change', field: 'created', to_value: 'WEB-1' }) === 'created the issue' &&
  activityLine({ kind: 'change', field: 'status', to_value: 'Done' }) === 'set Status to Done' &&
  activityLine({ kind: 'change', field: 'priority', to_value: 'high' }) === 'set Priority to High' &&
  activityLine({ kind: 'change', field: 'assignee', to_value: null }) === 'cleared Owner' &&
  activityLine({ kind: 'change', field: 'custom:Go live', to_value: '2026-10-21' }) === 'set Go live to Oct 21, 2026' &&
  activityLine({ kind: 'change', field: 'flag', to_value: 'Waiting on keys' }) === 'flagged the issue' &&
  activityLine({ kind: 'change', field: 'flag', to_value: null }) === 'removed the flag',
  activityLine({ kind: 'change', field: 'priority', to_value: 'high' }))

// ---------------- the Summary's judgements (insights) ----------------
{
  const at = (day: string, time = '10:00') => `${day}T${time}:00`
  const T = (id: string, level: 'epic' | 'standard' | 'subtask') =>
    ({ id, name: id, level, icon: 'task', color: '#000', archived: false }) as import('../src/lib/types').IssueType
  const types = [T('t', 'standard'), T('ep', 'epic'), T('sub', 'subtask')]
  check('work items are the standard level only',
    insights.workItems([issue('w'), issue('e', { type_id: 'ep' }), issue('s', { type_id: 'sub' })], types).map((i) => i.id).join() === 'w')

  // Cycle time: from the first move into progress, else from creation.
  const moved = issue('m', { created_at: at('2026-10-01'), resolved_at: at('2026-10-06'), status_id: 'done' })
  const never = issue('n', { created_at: at('2026-10-01'), resolved_at: at('2026-10-03'), status_id: 'done' })
  const byIssue = insights.groupEvents([
    ev('m', 'status', at('2026-10-04'), 'todo', 'doing'),
    ev('m', 'status', at('2026-10-05'), 'doing', 'todo'),
    ev('m', 'status', at('2026-10-05', '12:00'), 'todo', 'doing'),
    ev('m', 'status', at('2026-10-06'), 'doing', 'done'),
  ])
  check('cycle time runs from the first move into progress', insights.cycleDays(moved, byIssue, statuses) === 2)
  check('…or from creation when it never showed as in progress', insights.cycleDays(never, byIssue, statuses) === 2)
  check('…and an open issue has none', insights.cycleDays(issue('o'), byIssue, statuses) === null)
  check('median and percentile', insights.median([5, 1, 3]) === 3 && insights.median([1, 2, 3, 4]) === 2.5 &&
    insights.percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.85) === 9)
  check('aging waits for five finished items, then uses their 85th percentile',
    insights.agingThreshold([1, 2]) === 14 && insights.agingThreshold([1, 2, 3, 4, 10]) === 10 &&
    insights.agingThreshold([1, 2, 2, 2, 3, 4, 10]) === 4)

  const weeks = insights.flowSeries([moved, never], byIssue, statuses, 3, '2026-10-07')
  check('flow counts what finished each week, oldest first', weeks.map((w) => w.completed).join() === '0,0,2' && weeks[2].medianCycle === 2,
    JSON.stringify(weeks))
  check('throughput samples skip the weeks before anything ever finished', insights.throughputSamples(weeks).join() === '2')

  // Monte Carlo, with a generator that always draws the same week.
  const fixed = () => 0
  check('a forecast replays the remaining work against past weeks',
    JSON.stringify(insights.monteCarlo(6, [4], 3, fixed)) === '[11,11,11]')
  check('…finishing part-way through a week', insights.monteCarlo(2, [4], 1, fixed)![0] === 4)
  check('…and needs some finished work to draw on', insights.monteCarlo(3, [0, 0], 10, fixed) === null)
  const seeded = insights.mulberry32(insights.seedOf('rl-1'))
  const again = insights.mulberry32(insights.seedOf('rl-1'))
  check('the generator is seeded: the same release forecasts the same', seeded() === again() && seeded() === again())

  // Releases
  // Undated releases predate the required release date; nextRelease still copes.
  const R = (id: string, release_date: string | null, extra: Partial<Release> = {}): Release => ({ id, project_id: 'p', name: id, description: '',
    notes: '', start_date: null, release_date: release_date as string, status: 'unreleased', released_at: null, created_at: at('2026-10-01'), ...extra })
  check('the next release is the soonest unreleased, undated last',
    insights.nextRelease([R('late', '2026-12-01'), R('undated', null), R('soon', '2026-11-01'), R('shipped', '2026-10-01', { status: 'released' })])?.id === 'soon')
  check('…or an undated one when nothing has a date', insights.nextRelease([R('undated', null)])?.id === 'undated')
  check('…or none', insights.nextRelease([R('shipped', null, { status: 'released' })]) === null)

  const rel = R('r', '2026-10-31', { start_date: '2026-10-01' })
  const open4 = ['a', 'b', 'c', 'd'].map((id) => issue(id, { release_id: 'r', story_points: 1 }))
  const doneOne = issue('z', { release_id: 'r', status_id: 'done', story_points: 2, assignee_id: 'p1' })
  const h = insights.releaseHealth(rel, [...open4, doneOne], statuses, [4, 4, 4], '2026-10-21', fixed)
  check('a release counts its work and effort', h.total === 5 && h.done === 1 && h.points.total === 6 && h.points.done === 2 && h.unassigned === 4)
  check('…forecasts from recent throughput', h.forecast?.p50 === 7 && h.forecast.chance === 1, JSON.stringify(h.forecast))
  check('…and is on track when it will likely make its date', h.verdict.label === 'On track' && h.verdict.tone === 'good')
  const slow = insights.releaseHealth(rel, open4, statuses, [1, 1, 1], '2026-10-21', fixed)
  check('…off track when it likely won\'t', slow.verdict.label === 'Off track', JSON.stringify(slow.forecast))
  const coin = insights.releaseHealth(rel, open4, statuses, [4, 4, 1, 1], '2026-10-21', insights.mulberry32(7))
  check('…at risk in between', coin.verdict.label === 'At risk', JSON.stringify(coin.forecast))
  const young = insights.releaseHealth(rel, open4, statuses, [4, 4], '2026-10-21', fixed)
  check('without three weeks of history, no forecast: time gone against work done', young.forecast === null && young.verdict.label === 'At risk')
  check('…a release past its date is overdue', insights.releaseHealth(rel, open4, statuses, [4, 4, 4], '2026-11-02', fixed).verdict.label === 'Overdue')
  check('…one with nothing open is ready', insights.releaseHealth(rel, [doneOne], statuses, [], '2026-11-02').verdict.label === 'Ready')
  check('…and one without a date says so', insights.releaseHealth(R('u', null), open4, statuses, [4, 4, 4], '2026-10-21', fixed).verdict.label === 'No date')

  // Cycles
  const pts = (remaining: (number | null)[], start = 10) =>
    remaining.map((r, i) => ({ day: `d${i}`, ideal: start - (start * i) / (remaining.length - 1), remaining: r }))
  const active = cycle0
  check('a cycle burning at pace is on track', insights.cycleHealth(active, pts([10, 8, 6, null, null, null]), 'effort').verdict.label === 'On track')
  check('…one that will leave a little is at risk', insights.cycleHealth(active, pts([10, 8, 6, 3, null]), 'effort').verdict.label === 'At risk',
    JSON.stringify(insights.cycleHealth(active, pts([10, 8, 6, 3, null]), 'effort')))
  const spilling = insights.cycleHealth(active, pts([10, 10, 9, null, null, null]), 'effort')
  check('…one that will leave more says how much will spill', spilling.verdict.label === 'Will spill ~8 effort' && spilling.verdict.tone === 'bad',
    spilling.verdict.label)
  check('…on day one it is too early', insights.cycleHealth(active, pts([10, null, null]), 'effort').verdict.label === 'Too early')
  check('…a past cycle says what spilled',
    insights.cycleHealth({ ...active, state: 'past' }, pts([3, 2, 1], 3), 'issues').verdict.label === 'Spilled 1 issue')
  const scope = insights.scopeChange(active, insights.groupEvents([
    ev('x', 'cycle', at('2026-10-06'), null, 's'), ev('y', 'cycle', at('2026-10-04'), null, 's'), ev('z', 'cycle', at('2026-10-07'), 's', null),
  ]))
  check('scope added and removed after a cycle started', scope.added.join() === 'x' && scope.removed.join() === 'z')

  // Time in status: clipped to the window at both ends.
  const t = issue('t', { status_id: 'done', created_at: at('2026-10-01') })
  const tEvents = insights.groupEvents([
    ev('t', 'status', at('2026-10-02'), 'todo', 'doing'),
    ev('t', 'status', at('2026-10-08'), 'doing', 'done'),
  ])
  const win = (d: string) => new Date(at(d)).getTime()
  const tis = insights.timeInStatus([t], tEvents, statuses, win('2026-10-04'), win('2026-10-06'))
  check('time in status counts only the window', tis.find((r) => r.status.id === 'doing')?.total === 2 &&
    tis.find((r) => r.status.id === 'todo')?.passed === 0, JSON.stringify(tis.map((r) => [r.status.id, r.total, r.passed, r.now])))
  check('…and where it stood at the window\'s end', tis.find((r) => r.status.id === 'doing')?.now === 1)
  const whole = insights.timeInStatus([t], tEvents, statuses, win('2026-09-01'), win('2026-10-09'))
  check('…from its creation when that is later', whole.find((r) => r.status.id === 'todo')?.total === 1 &&
    whole.find((r) => r.status.id === 'doing')?.total === 6 && whole.find((r) => r.status.id === 'done')?.now === 1)
  check('the bottleneck is the slowest in-progress status', insights.bottleneck(whole)?.status.id === 'doing')

  // On time
  const cyclesById = new Map([['s', { end_date: '2026-10-09' }]])
  check('on time by the due date', insights.onTime({ resolved_at: at('2026-10-05'), due_date: '2026-10-05', cycle_id: null }, [], cyclesById) === true &&
    insights.onTime({ resolved_at: at('2026-10-06'), due_date: '2026-10-05', cycle_id: null }, [], cyclesById) === false)
  check('…else within its cycle', insights.onTime({ resolved_at: at('2026-10-09'), due_date: null, cycle_id: 's' }, [], cyclesById) === true &&
    insights.onTime({ resolved_at: at('2026-10-10'), due_date: null, cycle_id: 's' }, [], cyclesById) === false)
  check('…late if it ever spilled', insights.onTime({ resolved_at: at('2026-10-09'), due_date: null, cycle_id: 's' }, [{ completed: false }], cyclesById) === false)
  check('…not judged without either, or while open', insights.onTime({ resolved_at: at('2026-10-09'), due_date: null, cycle_id: null }, [], cyclesById) === null &&
    insights.onTime({ resolved_at: null, due_date: '2026-10-01', cycle_id: null }, [], cyclesById) === null)

  const finished = [
    issue('p1a', { assignee_id: 'p1', resolved_at: at('2026-10-05'), due_date: '2026-10-05', story_points: 3 }),
    issue('p1b', { assignee_id: 'p1', resolved_at: at('2026-10-07'), due_date: '2026-10-05', story_points: 2 }),
    issue('p2a', { assignee_id: 'p2', resolved_at: at('2026-10-05'), story_points: 8 }),
    issue('nobody', { resolved_at: at('2026-10-05'), story_points: 13 }),
  ]
  const people = insights.personStats(finished, [], [], new Map(), statuses)
  check('people: finished work per assignee, most effort first, unassigned left out',
    people.map((p) => `${p.assignee}:${p.issues}:${p.points}`).join() === 'p2:1:8,p1:2:5', JSON.stringify(people))
  check('…with the on-time rate of what could be judged', people[1].rate === 0.5 && people[1].judged === 2 && people[0].rate === null)
  const board = insights.leaderboard(people)
  check('the leaderboard ranks by effort', board.unit === 'effort' && board.rows[0].assignee === 'p2')
  const byCount = insights.leaderboard(insights.personStats(finished.map((i) => ({ ...i, story_points: null })), [], [], new Map(), statuses))
  check('…by issues when nothing is estimated', byCount.unit === 'issues' && byCount.rows[0].assignee === 'p1')

  // Epics
  const epic = issue('E', { type_id: 'ep', start_date: '2026-10-01', due_date: '2026-10-31' })
  const kids = [issue('k1', { parent_id: 'E', status_id: 'done' }), issue('k2', { parent_id: 'E', status_id: 'doing' }), issue('k3', { parent_id: 'E' }),
    issue('k4', { parent_id: 'E' })]
  const [row] = timelineRows([epic, ...kids], types, statuses)
  check('an epic under way is in progress', insights.epicInProgress(row, statuses, '2026-10-21'))
  check('…on track while its work keeps up with its time', insights.epicHealth(row, statuses, '2026-10-08').verdict.label === 'On track')
  check('…at risk when its time runs ahead of its work', insights.epicHealth(row, statuses, '2026-10-21').verdict.label === 'At risk')
  check('…overdue past its end', insights.epicHealth(row, statuses, '2026-11-02').verdict.label === 'Overdue')
  const [idle] = timelineRows([issue('I', { type_id: 'ep' }), issue('i1', { parent_id: 'I' })], types, statuses)
  check('an epic with nothing started and no dates isn\'t in progress', !insights.epicInProgress(idle, statuses, '2026-10-21'))

  // Needs attention
  const now = new Date(at('2026-10-21')).getTime()
  const list = insights.needsAttention({
    open: [
      issue('blocked', { number: 1 }),
      issue('late', { number: 2, due_date: '2026-10-19' }),
      issue('stuck', { number: 3, status_id: 'doing', created_at: at('2026-10-01') }),
      issue('fresh', { number: 4, status_id: 'doing', created_at: at('2026-10-20') }),
      issue('focus', { number: 5 }),
      issue('fine', { number: 6, assignee_id: 'p1', story_points: 1 }),
      issue('flagged', { number: 7, flag_reason: 'Waiting on legal' }),
    ],
    byIssue: new Map(),
    statuses,
    blockers: new Map([['blocked', ['X-9']]]),
    focus: new Set(['focus', 'fine']),
    usesPoints: true,
    agingDays: 5,
    today: '2026-10-21',
    now,
  })
  check('needs attention: flagged, blocked and overdue first, then stuck, then unowned cycle work',
    list.map((a) => a.issue.id).join() === 'blocked,late,flagged,stuck,focus', list.map((a) => a.issue.id).join())
  check('…each saying why', list[0].reasons[0].text === 'Blocked by X-9' && list[1].reasons[0].text === '2 days overdue' &&
    list[2].reasons[0].text === 'Flagged: Waiting on legal' &&
    list[4].reasons.map((r) => r.kind).join() === 'unassigned,unestimated', JSON.stringify(list.map((a) => a.reasons)))
}

// ---------------- widgets and project features ----------------
{
  type P = Parameters<typeof widgetsLib.widgetsFor>[0]
  const all: P = { disabled_features: [], summary_widgets: null }
  check('a project shows the default widgets', widgetsLib.widgetsFor(all).join() === widgetsLib.defaultWidgets().join())
  check('…without the cycle ones when Cycles are off', !widgetsLib.widgetsFor({ ...all, disabled_features: ['cycles'] }).includes('cycle') &&
    !widgetsLib.availableWidgets({ ...all, disabled_features: ['cycles'] }).some((w) => w.key === 'velocity' || w.key === 'cycle_report'))
  check('the admins\' choice, minus unknown keys and those needing a feature that\'s off',
    widgetsLib.widgetsFor({ disabled_features: ['cycles'], summary_widgets: ['velocity', 'gone', 'flow', 'flow', 'people'] }).join() === 'flow,people')
  check('…and minus widgets whose feature is off',
    !widgetsLib.widgetsFor({ ...all, disabled_features: ['releases'] }).includes('release') &&
    !widgetsLib.availableWidgets({ ...all, disabled_features: ['releases'] }).some((w) => w.key === 'release'))
  check('toggling adds at the end or removes', widgetsLib.toggleWidget(['flow'], 'people', true).join() === 'flow,people' &&
    widgetsLib.toggleWidget(['flow', 'people'], 'flow', false).join() === 'people')
  check('the default saves as null, to follow later defaults', widgetsLib.layoutToSave(all, widgetsLib.defaultWidgets()) === null)
  check('a widget hidden only by a feature being off is kept when saving',
    JSON.stringify(widgetsLib.layoutToSave({ ...all, disabled_features: ['releases'], summary_widgets: ['release', 'flow'] }, ['people'])) ===
    '["people","release"]')

  const proj = { disabled_features: [] as import('../src/lib/types').ProjectFeature[] }
  check('every feature starts on', features.featureOn(proj, 'releases') && features.featureOn(proj, 'board') && features.featureOn(proj, 'tests'))
  check('turning off keeps a stable order', features.withFeature({ disabled_features: ['docs'] }, 'board', false).join() === 'board,docs' &&
    features.withFeature({ disabled_features: ['docs', 'board'] }, 'docs', true).join() === 'board')
  check('Board, Cycles and Tests can all go together',
    features.withFeature({ disabled_features: ['board', 'cycles'] }, 'tests', false).join() === 'board,cycles,tests')
  check('a tab\'s path names its feature', features.tabFeature('/releases/abc') === 'releases' && features.tabFeature('/settings') === null &&
    features.tabFeature('/cycles') === 'cycles' && features.tabFeature('/tests') === 'tests' && features.tabFeature('/worklog') === null &&
    features.tabFeature('') === null)
  check('a link to a turned-off tab lands on the summary',
    features.projectTabHref({ key: 'WEB', disabled_features: ['calendar'] }, 'calendar') === '/projects/WEB' &&
    features.projectTabHref({ key: 'WEB', disabled_features: [] }, 'calendar') === '/projects/WEB/calendar')
}

// ---------------- places, cycles and the board's columns ----------------
{
  const cy = (id: string, number: number, state: Cycle['state']): Cycle => ({ ...cycle0, id, number, name: `Cycle ${number}`, state })
  const cycles = [cy('c1', 1, 'past'), cy('c3', 3, 'upcoming'), cy('c2', 2, 'current'), cy('c0', 0, 'past')]
  check('the current, the upcoming and the past cycles (latest first)', cyclesLib.currentCycle(cycles)?.id === 'c2' &&
    cyclesLib.upcomingCycle(cycles)?.id === 'c3' && cyclesLib.pastCycles(cycles).map((c) => c.id).join() === 'c1,c0' &&
    cyclesLib.openCycles(cycles).map((c) => c.id).join() === 'c2,c3')
  check('days left count today, and stop at nothing', cyclesLib.cycleDaysLeft({ end_date: '2026-10-09' }, '2026-10-07') === 3 &&
    cyclesLib.cycleDaysLeft({ end_date: '2026-10-09' }, '2026-10-12') === 0)
  const keys = (level: import('../src/lib/types').IssueLevel, off: import('../src/lib/types').ProjectFeature[] = []) =>
    cyclesLib.placeTargets({ disabled_features: off }, cycles, level).map((t) => t.key).join()
  check('a standard issue goes to Triage, the worklog, the board or an open cycle', keys('standard') === 'triage,worklog,board,cycle:c2,cycle:c3')
  check('…not where the feature is off', keys('standard', ['board', 'cycles']) === 'triage,worklog')
  check('an epic stays in Triage or the worklog; a sub-task goes nowhere alone', keys('epic') === 'triage,worklog' && keys('subtask') === '')
  check('a cycle target writes the place and the cycle', JSON.stringify(cyclesLib.placePatch({ place: 'cycle', cycleId: 'c2' })) === '{"place":"cycle","cycle_id":"c2"}')
  check('where an issue is, in words', cyclesLib.placeName({ place: 'cycle', cycle_id: 'c2' }, cycles) === 'Cycle 2' &&
    cyclesLib.placeName({ place: 'triage', cycle_id: null }, cycles) === 'Triage' && cyclesLib.placeKey({ place: 'cycle', cycle_id: 'c2' }) === 'cycle:c2')

  const col = (id: string, position: number) => ({ id, project_id: 'p', name: id, position, wip_limit: null })
  const st = (id: string, position: number, column_id: string | null): ProjectStatus => ({ id, project_id: 'p', name: id, category: 'in_progress', position, column_id })
  const board = cyclesLib.boardColumns([col('b', 1), col('a', 0)], [st('review', 2, 'b'), st('qa', 3, 'b'), st('todo', 0, 'a'), st('off', 1, null)])
  check('columns left to right, each with its statuses in workflow order; a status in none is off the board',
    board.map((c) => `${c.id}:${c.statuses.map((x) => x.id).join('+')}`).join() === 'a:todo,b:review+qa')
  check('a card dropped in a column keeps its status if the column holds it, else takes the first',
    cyclesLib.statusForColumn(board[1], 'qa') === 'qa' && cyclesLib.statusForColumn(board[1], 'todo') === 'review' &&
    cyclesLib.statusForColumn({ ...board[1], statuses: [] }, 'todo') === null)
  check('…the first the workflow allows, or none', cyclesLib.statusForColumn(board[1], 'todo', (to) => to === 'qa') === 'qa' &&
    cyclesLib.statusForColumn(board[1], 'todo', () => false) === null)

  // The workflow's moves
  const t = (from: string, to: string) => ({ project_id: 'p', from_status_id: from, to_status_id: to })
  const moves = [t('todo', 'doing'), t('doing', 'done')]
  check('an open workflow allows any move', workflowLib.canMove({ restricted_workflow: false }, moves, 'todo', 'done'))
  check('a restricted one only its own, and staying put', workflowLib.canMove({ restricted_workflow: true }, moves, 'todo', 'doing') &&
    !workflowLib.canMove({ restricted_workflow: true }, moves, 'todo', 'done') && workflowLib.canMove({ restricted_workflow: true }, moves, 'done', 'done'))
  check('…offering where it is and where it may go, in order',
    workflowLib.allowedStatuses({ restricted_workflow: true }, moves, statuses, 'doing').map((x) => x.id).join() === 'doing,done')
  check('restricting starts from every move', workflowLib.everyMove(statuses).length === 6)
  const stuck = workflowLib.stuckStatuses(['todo>doing'], statuses)
  check('…and the builder spots what nothing reaches or leaves', stuck.unreachable.map((x) => x.id).join() === 'done' &&
    stuck.deadEnds.map((x) => x.id).join() === 'doing')
  check('…saving only moves between statuses still there', JSON.stringify(workflowLib.movesToSave(['todo>doing', 'todo>gone', 'x>x'], statuses)) ===
    '[{"from":"todo","to":"doing"}]')
}

// ---------------- planned work has an owner ----------------
{
  const { needsOwner } = await import('../src/lib/cycles')
  const board = { place: 'board', cycle_id: null } as const
  check('planning something without an owner needs one', needsOwner(issue('a'), board) && needsOwner(issue('a'), { place: 'cycle', cycle_id: 'c' }) &&
    needsOwner(issue('a', board), { place: 'cycle', cycle_id: 'c' }))
  check('…not with one, on the way back, or where it is already', !needsOwner(issue('a', { assignee_id: 'p1' }), board) &&
    !needsOwner(issue('a', board), { place: 'worklog', cycle_id: null }) && !needsOwner(issue('a', board), board))
}

// ---------------- the board's Filter button ----------------
{
  const { viewMatcher, boardFilterCount, boardFilterValues, BOARD_FILTER_FIELDS, boardViewFromParams, boardViewToParams, isNarrowed } = boardFilterLib
  const F = boardViewFromParams(new URLSearchParams())
  type Asked = typeof F.fields
  const epic = issue('ep')
  const story = issue('s', { place: 'board', parent_id: 'ep', assignee_id: 'a', status_id: 'doing', labels: ['web', 'ui'] })
  const sub = issue('sub', { place: 'board', parent_id: 's', assignee_id: 'b', coassignee_ids: ['a'], type_id: 'sub' })
  const loose = issue('l')
  const all = [story, sub, loose]
  const find = (id: string) => [epic, ...all].find((i) => i.id === id)
  const keeps = (fields: Asked, from: Issue[] = all, custom: Field[] = []) =>
    from.filter(viewMatcher({ ...F, fields }, find, custom, '2026-10-21')).map((i) => i.id).join()
  const fieldOf = (key: string) => BOARD_FILTER_FIELDS.find((d) => d.key === key)!
  check('no field, or an emptied one, keeps everything', keeps({}) === 's,sub,l' && keeps({ status: [] }) === 's,sub,l')
  check('a parent keeps its children, an epic their sub-tasks too', keeps({ parent: ['s'] }) === 'sub' && keeps({ parent: ['ep'] }) === 's,sub')
  check('owner and assignee are fields of their own', keeps({ owner: ['a'] }) === 's' && keeps({ assignee: ['a'] }) === 'sub')
  check('status, type and labels', keeps({ status: ['doing'] }) === 's' && keeps({ type: ['sub'] }) === 'sub' && keeps({ labels: ['ui', 'other'] }) === 's')
  check('“none” keeps what has nothing there, beside other values', keeps({ parent: ['__none'] }) === 'l' && keeps({ owner: ['__none', 'b'] }) === 'sub,l' &&
    keeps({ labels: ['__none'] }) === 'sub,l')
  check('work waiting in the worklog has no status, not To Do; closed there it has one', keeps({ status: ['todo'] }) === 'sub' && keeps({ status: ['__none'] }) === 'l' &&
    keeps({ status: ['done'] }, [issue('c', { status_id: 'done', resolved_at: '2026-10-01T09:00:00' })]) === 'c')
  check('any value of a field, every field in use', keeps({ owner: ['a', 'b'], parent: ['ep'], status: ['todo'] }) === 'sub')
  check('…counted by field, not by value', boardFilterCount({ owner: ['a', 'b'], status: ['todo'], labels: [] }) === 2 && boardFilterCount({}) === 0)
  check('a field offers what the issues have, and what is ticked', boardFilterValues(fieldOf('owner'), all, ['gone'], find).sort().join() === '__none,a,b,gone')
  const view = { text: 'a, b', people: ['p1', 'none'], flagged: true, group: 'epic' as const, subtasks: true, fields: { owner: ['__none', 'p2'], labels: ['ui, web', 'x'] } }
  const address = boardViewToParams(view, new URLSearchParams('cycle=2&issue=WEB-1&status=old')).toString()
  check('the board’s view goes through its address and back, a label’s comma too',
    JSON.stringify(boardViewFromParams(new URLSearchParams(address))) === JSON.stringify(view), address)
  check('…the cycle and an open issue kept, a field no longer in use dropped', address.startsWith('cycle=2&issue=WEB-1&') && !address.includes('status'), address)
  check('…nothing in it when nothing is in use', boardViewToParams(boardViewFromParams(new URLSearchParams('group=nonsense'))).toString() === '')
  {
    const { fieldsToQuery, fieldsFromQuery, sameFields } = boardFilterLib
    const query = fieldsToQuery({ ...view.fields, type: [] })
    check('a saved filter’s fields come back the same, an emptied one left out', JSON.stringify(query) === '{"owner":"__none,p2","labels":"ui\\\\, web,x"}' &&
      sameFields(fieldsFromQuery(query), view.fields), JSON.stringify(query))
    check('…the same in any order, not with a value more', sameFields({ labels: ['x', 'ui, web'], owner: ['p2', '__none'], type: [] }, view.fields) &&
      !sameFields({ ...view.fields, type: ['bug'] }, view.fields))
    check('…never the search, people or Flagged, nor what isn’t understood', JSON.stringify(fieldsFromQuery({ q: 'hero', people: 'p1', flagged: 'yes', group: 'epic', odd: 'x', labels: ['a'] })) === '{}')
  }
  const mine = issue('m', { assignee_id: 'me', title: 'Hero banner' })
  const theirs = issue('t', { assignee_id: 'them', coassignee_ids: ['helper'], flag_reason: 'Waiting on copy' })
  const rows = [mine, theirs, loose]
  // The fields a person can add.
  const dated = [issue('late', { due_date: '2026-10-20', story_points: 5, priority: 'high', status_since: '2026-10-01T09:00:00' }),
    issue('kept', { due_date: '2026-10-20', resolved_at: '2026-10-20T09:00:00', story_points: 1 }), issue('soon', { due_date: '2026-10-25', status_since: '2026-10-20T09:00:00' }), issue('open')]
  check('due: late is still open; a preset, a range, or none', keeps({ due: ['overdue'] }, dated) === 'late' && keeps({ due: ['week'] }, dated) === 'soon' &&
    keeps({ due: ['..2026-10-20'] }, dated) === 'late,kept' && keeps({ due: ['__none'] }, dated) === 'open')
  check('effort in a range or none, priority, days in the status (done work has none)', keeps({ effort: ['2..'] }, dated) === 'late' && keeps({ effort: ['__none'] }, dated) === 'soon,open' &&
    keeps({ priority: ['high'] }, dated) === 'late' && keeps({ statusAge: ['7..'] }, dated) === 'late,open')
  check('resolved: the day it was done, never open work', keeps({ resolved: ['2026-10-20..2026-10-20'] }, dated) === 'kept' &&
    keeps({ resolved: ['..2026-10-19'] }, dated) === '' && keeps({ resolved: ['..2026-10-21'] }, dated) === 'kept')
  check('…a range that says nothing asks for nothing', keeps({ due: ['whenever'] }, dated) === 'late,kept,soon,open')
  const own = (id: string, kind: Field['kind'], options: string[] = []): Field => ({ id, project_id: 'p', name: id, kind, options, issue_type_ids: null, required: false, position: 0 })
  const customs = [own('team', 'select', ['Core', 'Growth']), own('tags', 'multi_select'), own('ok', 'checkbox'), own('size', 'number'), own('on', 'date'), own('note', 'text')]
  const filled = [issue('x', { custom: { team: 'Core', tags: ['a', 'b'], ok: true, size: 3, on: '2026-10-21', note: 'Ask Legal' } }), issue('y', { custom: { team: 'Growth', size: 9 } }), issue('z')]
  const byOwn = (fields: Asked) => keeps(fields, filled, customs)
  check('the project’s own fields: choices, a checkbox, none', byOwn({ 'cf.team': ['Core', '__none'] }) === 'x,z' && byOwn({ 'cf.tags': ['b'] }) === 'x' &&
    byOwn({ 'cf.ok': ['no'] }) === 'y,z')
  check('…a number, a date, words', byOwn({ 'cf.size': ['4..'] }) === 'y' && byOwn({ 'cf.on': ['today'] }) === 'x' && byOwn({ 'cf.note': ['legal'] }) === 'x' && byOwn({ 'cf.note': ['__none'] }) === 'y,z')
  check('…one deleted since asks for nothing', byOwn({ 'cf.gone': ['a'] }) === 'x,y,z')
  const added = boardViewToParams({ ...F, fields: { due: ['2026-10-01..'], 'cf.team': ['Core', 'R&D, EU'] } }, new URLSearchParams('issue=WEB-1&cf.old=x&priority=high'))
  check('…all in the address, replacing what was there', added.toString().startsWith('issue=WEB-1&') && !added.has('cf.old') && !added.has('priority') &&
    JSON.stringify(boardViewFromParams(added).fields) === '{"due":["2026-10-01.."],"cf.team":["Core","R&D, EU"]}', added.toString())
  const left = (f: Partial<typeof F>) => rows.filter(viewMatcher({ ...F, ...f }, find, [])).map((i) => i.id).join()
  check('nothing asked for keeps everything', left({}) === 'm,t,l' && !isNarrowed(F) && !isNarrowed({ ...F, group: 'epic', text: ' ' }))
  check('words match the key or the title', left({ text: 'banner' }) === 'm' && left({ text: 'T' }) === 't')
  check('people match any of them, owner or assignee, "none" what has no owner', left({ people: ['none', 'them'] }) === 't,l' && left({ people: ['helper'] }) === 't')
  check('“Flagged” keeps flagged ones, and all of it combines', left({ flagged: true }) === 't' && left({ flagged: true, people: ['me'] }) === '' &&
    left({ people: ['them'], fields: { parent: ['__none'] } }) === 't' && isNarrowed({ ...F, fields: { parent: ['__none'] } }))
  check('…never an epic the board has not read', boardFilterValues(fieldOf('parent'), [sub], [], (id) => (id === 's' ? story : undefined)).join() === 's')
}

// ---------------- the worklog's epics and selection ----------------
{
  const { epicProgress } = backlogLib
  const p = epicProgress([
    issue('a', { status_id: 'done', story_points: 3 }), issue('b', { status_id: 'doing', story_points: 2 }), issue('c'),
  ], statuses)
  check('an epic’s progress counts done, in progress and effort', p.total === 3 && p.done === 1 && p.inProgress === 1 &&
    p.points === 5 && p.donePoints === 3, JSON.stringify(p))

  const { blockRanks, nextSelection, epicTargetOf } = backlogLib
  const list = [issue('a', { rank: 100 }), issue('b', { rank: 200 }), issue('c', { rank: 300 })]
  const mid = blockRanks(list, 1, ['x', 'y', 'z'])
  check('a block goes between its neighbours, evenly and in order', JSON.stringify(mid) === '[125,150,175]', JSON.stringify(mid))
  check('…at the top below the first, at the end after the last', JSON.stringify(blockRanks(list, 0, ['x', 'y'])) === '[-1948,-924]' &&
    JSON.stringify(blockRanks(list, 3, ['x', 'y'])) === '[1324,2348]')
  check('…leaving out the rows that move', JSON.stringify(blockRanks(list, 1, ['a', 'c'])) === '[1224,2248]' &&
    JSON.stringify(blockRanks([], 0, ['x'])) === '[1024]')
  check('…and asks for a rerank when there is no room', blockRanks([issue('a', { rank: 1 }), issue('b', { rank: 1 + 1e-7 })], 1, ['x', 'y']) === null)
  const order = ['a', 'b', 'c', 'd']
  check('Cmd/Ctrl adds or drops one', JSON.stringify(nextSelection(['a'], 'c', 'toggle', order, 'a')) === '["a","c"]' &&
    JSON.stringify(nextSelection(['a', 'c'], 'a', 'toggle', order, 'c')) === '["c"]')
  check('Shift adds the range from the last one picked', JSON.stringify(nextSelection(['d', 'b'], 'd', 'range', order, 'b')) === '["d","b","c"]' &&
    JSON.stringify(nextSelection([], 'c', 'range', order, 'x')) === '["c"]')
  const t1 = epicTargetOf([issue('w', { parent_id: 'ep' })])
  const t2 = epicTargetOf([issue('w', { parent_id: 'ep' }), issue('v')])
  check('the epic menu names one issue, or how many', t1.name === 'W' && t1.epicId === 'ep' && t1.hasEpic &&
    t2.name === '2 issues' && t2.epicId === null && t2.hasEpic)
}

{
  const key = (k: string, extra: Partial<KeyboardEvent> = {}, target: EventTarget | null = document.body) =>
    ({ key: k, metaKey: false, ctrlKey: false, altKey: false, repeat: false, target, ...extra })
  const input = document.createElement('input')
  const inMenu = document.createElement('li')
  const menu = document.createElement('ul')
  menu.setAttribute('role', 'menu')
  menu.append(inMenu)
  check('a bare letter is a page shortcut', isPlainKey(key('e'), 'e') && isPlainKey(key('E'), 'e') && !isPlainKey(key('f'), 'e'))
  check('…but not with a modifier or held down', !isPlainKey(key('e', { metaKey: true }), 'e') && !isPlainKey(key('e', { ctrlKey: true }), 'e') &&
    !isPlainKey(key('e', { altKey: true }), 'e') && !isPlainKey(key('e', { repeat: true }), 'e'))
  check('…nor typed in a field or pressed in a menu', !isPlainKey(key('e', {}, input), 'e') && !isPlainKey(key('e', {}, inMenu), 'e'))
}

// ---------------- test cases ----------------
{
check('spreadsheet text: tabs between cells, a line per row, quoted cells keep their tabs, breaks and quotes',
  JSON.stringify(tc.parseTsv('a\tb\r\n"two\nlines"\t"say ""hi""\tthere"\n')) === '[["a","b"],["two\\nlines","say \\"hi\\"\\tthere"]]',
  JSON.stringify(tc.parseTsv('a\tb\r\n"two\nlines"\t"say ""hi""\tthere"\n')))
check('…a quote inside a plain cell is just a quote', JSON.stringify(tc.parseTsv('5" screen\tok')) === '[["5\\" screen","ok"]]')
check('…empty cells count', JSON.stringify(tc.parseTsv('a\t\tc')) === '[["a","","c"]]')
const grid = [['plain', 'two\nlines'], ['tab\there', 'say "hi"']]
check('…and what the sheet copies reads back the same', JSON.stringify(tc.parseTsv(tc.toTsv(grid))) === JSON.stringify(grid))
check('a header row is recognised by its names, whatever the order',
  JSON.stringify(tc.headerColumns(['Test Case ID', 'Scenario', 'Steps', 'Expected Result', 'Module', 'Notes'])) ===
  '["key","title","description","expected","areas","result"]')
check('…but a row of data isn’t one', tc.headerColumns(['Sign up', 'Account made', 'Functional']) === null &&
  tc.headerColumns(['Type', 'Level']) === null)
const ctx = { types: ['Functional', 'UI'], levels: ['Smoke', 'Regression'], areas: ['Checkout'] }
const typed = tc.parseCell('type', ' ui ', ctx)
check('a type is spelt as the project spells it', typed.ok && typed.value.type === 'UI')
const bad = tc.parseCell('level', 'Critical', ctx)
check('…and one not on the list says so', !bad.ok && bad.error === '"Critical" isn\'t one of this project\'s test levels.')
const cleared = tc.parseCell('type', '', ctx)
check('…an empty cell clears it', cleared.ok && cleared.value.type === null)
const noTitle = tc.parseCell('title', '   ', ctx)
check('a summary can’t be blank', !noTitle.ok)
check('areas: split on commas, spelt as known, each once', JSON.stringify(tc.parseAreas('checkout; Cart,  cart ,', ctx.areas)) === '["Checkout","Cart"]')
check('statuses as people write them', tc.parseStatus('Passed') === 'pass' && tc.parseStatus('FAIL') === 'fail' && tc.parseStatus('n/a') === 'skipped' &&
  tc.parseStatus('') === null && tc.parseStatus('maybe') === undefined)
check('an issue by key or by number in the project', tc.parseIssueRef('web-12', 'WEB') === 'WEB-12' && tc.parseIssueRef('7', 'WEB') === 'WEB-7' &&
  tc.parseIssueRef('', 'WEB') === null && tc.parseIssueRef('nope', 'WEB') === undefined)
const tcase = (extra: Partial<import('../src/lib/types').TestCase>) => ({
  id: 'x', project_id: 'p', number: 1, key: 'WEB-T1', issue_id: 'i-1', title: 'Pay by card', description: 'Open the cart', expected: '',
  type: 'Functional', level: 'Regression', areas: ['Checkout'], rank: 1, last_status: null, last_reason: null, last_environment: null,
  last_recorded_by: null, last_recorded_at: null, created_by: null, created_at: '', updated_at: '', updated_by: null,
  script_repo: null, script_path: null, script_title: null, automated_at: null, ...extra,
})
const f = (extra: Partial<import('../src/lib/testCases').TestFilter>) => ({ ...tc.EMPTY_TEST_FILTER, ...extra })
const key12 = () => 'WEB-12'
check('the filter: type, level, area, status (or not run) and issue',
  tc.matchesTestCase(tcase({}), f({ type: 'Functional', level: 'Regression', area: 'checkout', status: 'none', issue: 'WEB-12' }), key12) &&
  !tc.matchesTestCase(tcase({ last_status: 'pass' }), f({ status: 'none' }), key12) &&
  !tc.matchesTestCase(tcase({}), f({ issue: 'WEB-13' }), key12))
check('…and every word searched, in any of its text', tc.matchesTestCase(tcase({}), f({ q: 'cart web-t1' }), key12) &&
  !tc.matchesTestCase(tcase({}), f({ q: 'cart refund' }), key12))
check('…which round-trips through the address, the issue as `for`',
  JSON.stringify(tc.testFilterFromParams(tc.testFilterToParams(f({ q: 'pay', status: 'fail', issue: 'WEB-12' })))) ===
  JSON.stringify(f({ q: 'pay', status: 'fail', issue: 'WEB-12' })) && tc.testFilterToParams(f({ issue: 'WEB-12' })).toString() === 'for=WEB-12')
const cases = [
  tcase({ id: 'a', type: 'UI', level: null, areas: ['Checkout', 'Cart'], issue_id: 'i-12' }),
  tcase({ id: 'b', type: 'Retired', areas: [], issue_id: null }),
  tcase({ id: 'c', type: null, areas: ['cart'], issue_id: 'i-3' }),
  tcase({ id: 'd', type: 'Functional', areas: ['Checkout'], issue_id: 'i-12' }),
]
const gctx = { types: ctx.types, levels: ctx.levels,
  issue: (id: string) => ({ 'i-12': { key: 'WEB-12', title: 'Pay' }, 'i-3': { key: 'WEB-3', title: 'Cart' } } as Record<string, { key: string; title: string }>)[id] }
const shape = (by: import('../src/lib/testCases').TestGroupBy) =>
  tc.groupTestCases(cases, by, gctx).map((g) => `${g.label}:${g.cases.map((c) => c.id).join('')}`).join(' | ')
check('grouped by type: the project’s order, then values off the list, then none', shape('type') === 'Functional:d | UI:a | Retired:b | No type:c', shape('type'))
check('grouped by area: by name, a case under each of its areas, one spelling per area', shape('area') === 'Cart:ac | Checkout:ad | No area:b', shape('area'))
check('grouped by issue: by number, the key and title as its name', shape('issue') === 'WEB-3 Cart:c | WEB-12 Pay:ad | No issue:b', shape('issue'))
check('…and the grouping comes from the address', tc.groupFromParams(new URLSearchParams('group=area')) === 'area' &&
  tc.groupFromParams(new URLSearchParams('group=nonsense')) === null)
check('counts by latest result', JSON.stringify(tc.testCounts([{ last_status: 'pass' }, { last_status: 'fail' }, { last_status: null }, { last_status: 'pass' }])) ===
  '{"total":4,"pass":2,"fail":1,"blocked":0,"skipped":0,"none":1}')
}

done()
