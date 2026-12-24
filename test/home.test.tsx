// Your own corner: the dashboard (the meeting now and your note on it, your
// agenda, todos, issues and pinned notes), todos, and the notifications bell.
import { setupDom, choose, reporter, text, button, click, typeInto, labelled, submit, freezeToday, waitFor, settleLazy, dialog } from './setup'
setupDom()

const { mountApp, location } = await import('./app')
const { reset, signInAs, captured, table, googleCalendar, latency, emitRealtime, PEOPLE, TODAY } = await import('./mockSupabase')

const { check, done } = reporter()
freezeToday(TODAY)

// ---------------- the dashboard ----------------
reset()
table('issues').find((i) => i.id === 'i-web-4')!.coassignee_ids = ['p-sara']
signInAs(PEOPLE.member)
await mountApp('/dashboard')
check('the dashboard lists your open issues, owned or assigned', text().includes('My issues (4)') && text().includes('Hero banner') && text().includes('Headline copy') &&
  text().includes('Laptop for Hina') && !text().includes('Fix the footer links'))
check('…asking only for yours, unresolved', captured.selects.some((s) => s.table === 'issues' &&
  JSON.stringify(s.filters) === '[["","or",[["assignee_id","eq","p-sara"],["coassignee_ids","cs","{p-sara}"]]],["resolved_at","is",null]]'))
check('…flagging the overdue one', text().includes('Overdue · Oct 20'))
check('today’s and overdue todos are there', text().includes('Today (1)') && text().includes('Overdue (1)'))
const agenda = () => document.querySelector('[data-agenda="overdue"]')?.parentElement
const kinds = (root: Element | null | undefined) => [...(root?.querySelectorAll('[data-agenda]') ?? [])].map((r) => `${r.getAttribute('data-agenda')}:${r.textContent}`)
check('the agenda shows today by default', !!button('Today', document.querySelector('[aria-label="Agenda for"]')!)?.classList.contains('Mui-selected'))
const overdueBox = document.querySelector('[data-agenda="overdue"]')
check('overdue issues and todos are pinned first, oldest first, in their own box', !!overdueBox &&
  overdueBox.textContent!.startsWith('Overdue (2)') && kinds(overdueBox).length === 2 &&
  kinds(overdueBox)[0].startsWith('todo:Book the photographer') && kinds(overdueBox)[1].startsWith('issue:WEB-5Pricing page'), JSON.stringify(kinds(overdueBox)))
check('…before anything else on the agenda', agenda()?.querySelector('[data-agenda]') === overdueBox)
const todays = kinds(agenda()).filter((k) => !k.startsWith('overdue'))
check('today: the todo due today, marked as what it is', todays.some((k) => k.startsWith('todo:Write the brief')), JSON.stringify(todays))
check('…and nothing from later in the week', !agenda()?.textContent?.includes('Tomorrow') && !text().includes('WEB v1.0'))

await click(button('This week'))
const dayOf = (d: string) => document.querySelector(`[data-agenda-day="${d}"]`)
check('this week groups by day, from today to Sunday', !!dayOf('2026-10-21')?.textContent?.startsWith('Today') &&
  !dayOf('2026-10-22') && !dayOf('2026-10-26'))
check('…the overdue still on top', agenda()?.querySelector('[data-agenda]') === document.querySelector('[data-agenda="overdue"]'))
check('…and no cycles on it', !text().includes('Cycle 1'))
check('the choice is remembered on this device', window.localStorage.getItem('el-work:agenda-span') === 'week')

await click(document.querySelector<HTMLInputElement>('[data-agenda-day="2026-10-21"] [data-agenda="todo"] input'))
const ticked = captured.updates.find((u) => u.table === 'todos')
check('a todo can be ticked off from the agenda', typeof ticked?.values.done_at === 'string' && JSON.stringify(ticked.filters) === '[["id","eq","td-1"]]')
check('…and leaves it, and the todo card', await waitFor(() => !text().includes('Write the brief')))
window.localStorage.removeItem('el-work:agenda-span')
const panel = (id: string) => document.querySelector(`[data-panel="${id}"]`)
check('four panels: agenda, todos, issues and pinned notes', ['agenda', 'todos', 'issues', 'notes'].every((id) => !!panel(id)))
check('pinned notes show, and only those', await waitFor(() => !!panel('notes')?.textContent?.includes('Launch plan')) &&
  !panel('notes')?.textContent?.includes('Gift ideas') &&
  captured.selects.some((s) => s.table === 'notes' && JSON.stringify(s.filters) === '[["owner_id","eq","p-sara"],["pinned","eq",true]]'))
check('without Google Calendar, the dashboard offers to connect it for your meetings',
  !!panel('now')?.textContent?.includes('Your meetings, with notes') && !!button('Connect Google Calendar', panel('now')!))

// Your Google Calendar: a meeting under way at noon, one later today, one tomorrow.
const local = (d: string, t: string) => new Date(`${d}T${t}:00`).toISOString()
const gEvent = (id: string, title: string, d: string, from: string, to: string, extra = {}) => ({ id, title, all_day: false, start_date: null,
  end_date: null, starts_at: local(d, from), ends_at: local(d, to), url: `https://www.google.com/calendar/event?eid=${id}`, meeting_url: null,
  location: null, description: null, organizer: null, attendees: [], ...extra })
reset()
signInAs(PEOPLE.member)
googleCalendar.connected = true
googleCalendar.events = [
  gEvent('g-design', 'Design review', TODAY, '11:45', '12:30', { meeting_url: 'https://meet.google.com/abc-defg-hij',
    attendees: [{ email: PEOPLE.admin.email, name: null, response: 'accepted' }] }),
  gEvent('g-retro', 'Retro', TODAY, '15:00', '15:30'),
  gEvent('g-client', 'Client call', '2026-10-22', '09:00', '10:00'),
]
await mountApp('/dashboard')
const now = () => panel('now')
check('the meeting under way is up front', await waitFor(() => !!now()?.textContent?.includes('Design review')) &&
  !!now()?.textContent?.includes('Now') && /Ends in \d+ min/.test(now()?.textContent ?? ''), now()?.textContent)
check('…with a way to join, its guests, and what’s later today', button('Join', now()!)?.getAttribute('href') === 'https://meet.google.com/abc-defg-hij' &&
  !!now()?.textContent?.includes('Amna Khan') && !!now()?.textContent?.includes('Later today') && !!now()?.textContent?.includes('Retro'))
check('…and your notes on it, right there', !!labelled('Your notes on Design review', now()!))
await typeInto('Your notes on Design review', 'Ship the dark mode first', now()!)
check('notes taken there are saved as the meeting’s note', await waitFor(() => captured.inserts.some((i) => i.table === 'notes' &&
  i.rows[0].meeting_id === 'g-design' && i.rows[0].body === 'Ship the dark mode first' && i.rows[0].meeting_on === TODAY), 3000))
check('…and the agenda marks the meeting as noted', await waitFor(() => !!document.querySelector('[data-agenda="meeting"] [aria-label="Has your notes"]')))
check('the day at a glance counts today’s meetings', !!document.querySelector('[data-stat="meetings today"]')?.textContent?.startsWith('2'))
const meetingRows = () => [...document.querySelectorAll('[data-agenda="meeting"]')].map((r) => r.textContent)
check('today’s meetings are on the agenda, in order', meetingRows().length === 2 && !!meetingRows()[0]?.startsWith('Design review') &&
  !!meetingRows()[1]?.startsWith('Retro'), JSON.stringify(meetingRows()))
await click([...document.querySelectorAll('[data-agenda="meeting"]')].find((r) => r.textContent?.startsWith('Retro')))
check('clicking one opens it in a dialog, with your notes', !!dialog()?.textContent?.includes('Retro') &&
  !!labelled('Your notes on Retro', dialog()!) && location.pathname === '/dashboard')
await click(button('Close', dialog()!))
await click(button('This week'))
check('…and this week’s on their day', await waitFor(() => !!document.querySelector('[data-agenda-day="2026-10-22"]')?.textContent?.includes('Client call')) &&
  !!document.querySelector('[data-agenda-day="2026-10-22"] [data-agenda="meeting"]')?.textContent?.includes('Meeting9:00 AM'),
  document.querySelector('[data-agenda-day="2026-10-22"]')?.textContent ?? '')
window.localStorage.removeItem('el-work:agenda-span')

reset()
signInAs(PEOPLE.member)
googleCalendar.connected = true
googleCalendar.events = [gEvent('g-late', 'Late sync', TODAY, '16:00', '16:30')]
await mountApp('/dashboard')
// The clock runs on from noon: a slow machine gets here a minute or more later.
check('before the next meeting, it says when it starts', await waitFor(() => !!now()?.textContent?.includes('Late sync')) &&
  !!now()?.textContent?.includes('Next') && /Starts in (4 h|3 h 5\d min)/.test(now()?.textContent ?? ''), now()?.textContent)

reset()
signInAs(PEOPLE.member)
googleCalendar.connected = true
googleCalendar.events = [gEvent('g-early', 'Early sync', TODAY, '08:00', '08:30'), gEvent('g-client', 'Client call', '2026-10-22', '09:00', '10:00')]
await mountApp('/dashboard')
check('when today’s meetings are over, it says so, and what’s next', await waitFor(() => !!now()?.textContent?.includes('No more meetings today')) &&
  !!now()?.textContent?.includes('Client call'), now()?.textContent)

// ---------------- todos ----------------
const menuStarting = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => m.textContent?.includes(label))
const todoRow = (title: string) => [...document.querySelectorAll('[data-todo]')].find((r) => r.querySelector<HTMLInputElement>('input[aria-label="Todo"]')?.value === title)
const views = () => [...document.querySelectorAll('nav[aria-label="Todo lists"] [data-view]')].map((v) => v.getAttribute('data-view'))
const heading = () => document.querySelector('h2')?.textContent
// Navigations are transitions: the location probe moves before the page does,
// so wait for the view's own heading (generously: CI is slower).
async function openView(id: string, title: string) {
  await click(document.querySelector(`nav [data-view="${id}"]`))
  return waitFor(() => heading() === title, 5000)
}

reset()
signInAs(PEOPLE.member)
await mountApp('/todos')
check('the Todos page opens on your Inbox: todos on no list', !!todoRow('Write the brief') && !todoRow('Book the photographer'))
check('…beside Today, Tomorrow, This week and your lists, those shared with you among them', await waitFor(() => views().join() === 'inbox,today,tomorrow,week,tl-work,tl-launch', 5000), views().join())

await typeInto('New todo', 'Send the invoice')
await click(button('Due date'))
await click(menuStarting('Tomorrow'))
check('the add bar is one line, with icons that become chips: the due day', labelled('Due date')?.textContent === 'Tomorrow')
await submit(labelled('New todo'))
const todo = captured.inserts.find((i) => i.table === 'todos')?.rows[0]
check('a todo is added with its due day', todo?.title === 'Send the invoice' && todo.due_on === '2026-10-22' && todo.issue_id === null, JSON.stringify(todo))
check('…into the Inbox, assigned to nobody: there’s nobody to assign', todo?.list_id === null && todo.assignee_id === null && !button('Assign to') && !button('Add people'))
check('…and the bar is cleared for the next', labelled<HTMLInputElement>('New todo')?.value === '' && !!button('Due date') && labelled('Due date')?.tagName === 'BUTTON')

// Enter pressed again while the first is saving adds nothing more.
await typeInto('New todo', 'Only once')
const form = labelled('New todo')!.closest('form')!
const Submit = form.ownerDocument.defaultView!.Event
latency.writeMs = 300
for (let i = 0; i < 3; i++) form.dispatchEvent(new Submit('submit', { bubbles: true, cancelable: true }))
check('…saving shows in the bar', await waitFor(() => form.getAttribute('aria-busy') === 'true' && !!labelled('Adding', form), 200))
latency.writeMs = 0
await waitFor(() => form.getAttribute('aria-busy') === 'false')
check('…and a todo is added once however often Enter is pressed',
  captured.inserts.filter((i) => i.table === 'todos' && i.rows[0].title === 'Only once').length === 1)

await typeInto('New todo', 'Plan the launch party')
await click(button('Project'))
await click(menuStarting('Website'))
await submit(labelled('New todo'))
const projectTodo = captured.inserts.filter((i) => i.table === 'todos').at(-1)?.rows[0]
check('a todo can be about a project, without an issue', projectTodo?.project_id === 'pr-web' && projectTodo.issue_id === null,
  JSON.stringify(projectTodo))
check('…and shows its project', await waitFor(() => !!document.querySelector('[data-todo] a[href$="/projects/WEB/calendar"]')))

await click(labelled('Done: Write the brief'))
const doneUpdate = captured.updates.find((u) => u.table === 'todos')
check('ticking a todo marks it done', typeof doneUpdate?.values.done_at === 'string' && JSON.stringify(doneUpdate.filters) === '[["id","eq","td-1"]]',
  JSON.stringify(doneUpdate))
check('…and it moves to done', text().includes('Show 1 done'), text().match(/Show \d+ done/)?.[0])

// A list: what's filed there, and new todos go there.
check('a list shows the todos filed in it', await openView('tl-work', 'Work') && location.search === '?list=tl-work' && !!todoRow('Book the photographer') &&
  !todoRow('Send the invoice'))
await typeInto('New todo', 'Hire a florist')
await submit(labelled('New todo'))
const filed = captured.inserts.filter((i) => i.table === 'todos').at(-1)?.rows[0]
check('…and a todo added there is on it', filed?.list_id === 'tl-work' && !!todoRow('Hire a florist'), JSON.stringify(filed))
await click(button('More for Book the photographer'))
await click(menuStarting('Move to'))
await click(menuStarting('Inbox'))
check('a todo moves back to the Inbox', captured.updates.some((u) => u.table === 'todos' && u.values.list_id === null && JSON.stringify(u.filters) === '[["id","eq","td-2"]]') &&
  await waitFor(() => !todoRow('Book the photographer')))

// Smart views, across lists.
await openView('today', 'Today')
check('Today: what is due today and overdue, from every list', await waitFor(() => !!todoRow('Book the photographer')) &&
  text().includes('Overdue (1)') && !todoRow('Send the invoice'))
check('…but not what a shared list has assigned to someone else', !todoRow('Order the banners'))
await openView('tomorrow', 'Tomorrow')
check('Tomorrow: what is due tomorrow', await waitFor(() => !!todoRow('Send the invoice')) && !todoRow('Book the photographer'))
await typeInto('New todo', 'Call the caterer')
await submit(labelled('New todo'))
check('…where a new todo is due tomorrow', captured.inserts.filter((i) => i.table === 'todos').at(-1)?.rows[0].due_on === '2026-10-22')
await openView('week', 'This week')
check('This week: overdue, then each day to Sunday', await waitFor(() => !!todoRow('Send the invoice')) && !!todoRow('Book the photographer') &&
  text().includes('Overdue (1)'))
await click(button('More for Book the photographer'))
await click(labelled('Delete Book the photographer'))
check('a todo can be deleted', captured.deletes.some((d) => d.table === 'todos' && JSON.stringify(d.filters) === '[["id","eq","td-2"]]'))

await click(button('Smart views'))
await click(menuStarting('Tomorrow'))
await click(document.querySelector('.MuiBackdrop-root'))
check('the smart views shown are yours to choose', await waitFor(() => views().join() === 'inbox,today,week,tl-work,tl-launch', 5000), views().join())

await click(button('New list'))
await typeInto('New list name', 'Home')
await submit(labelled('New list name'))
const newList = captured.inserts.find((i) => i.table === 'todo_lists')?.rows[0]
check('a list is made in place, and opened', newList?.name === 'Home' && await waitFor(() => views().length === 6 &&
  heading() === 'Home', 5000), heading())
await click(button('List options for Home'))
await click(menuStarting('Delete list'))
check('deleting a list says its todos stay', !!dialog()?.textContent?.includes('back to your Inbox'))
await click(button('Delete list', dialog()!))
check('…and it goes', captured.deletes.some((d) => d.table === 'todo_lists') && await waitFor(() => heading() === 'Inbox' && !views().includes(String(newList?.id)), 5000))

// A shared list. Omar's Launch: Sara sees all of it and works on it, but it isn't hers.
const lastUpdate = (table: string) => captured.updates.filter((u) => u.table === table).at(-1)
await openView('tl-launch', 'Launch')
check('a list shared with you shows everything on it', await waitFor(() => !!todoRow('Order the banners')) && !!button('Show 1 done') &&
  !text().includes('Omar private todo'))
check('…who it’s assigned to', !!labelled('Order the banners is assigned to Omar Farooq'))
await click(button('More for Order the banners'))
check('…and someone else’s todo there is yours to move or delete too', !!menuStarting('Move to') && !!labelled('Delete Order the banners'))
await click(document.querySelector('.MuiBackdrop-root'))
await click(labelled('Order the banners is assigned to Omar Farooq'))
check('…only people on the list can be assigned', [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent?.replace(/^[A-Z]{2}(?=[A-Z][a-z])/, '')).join() ===
  'Omar Farooq,Sara Iqbal (you),No one', [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent).join())
await click(menuStarting('Sara Iqbal'))
check('…and you can assign it', lastUpdate('todos')?.values.assignee_id === 'p-sara' && await waitFor(() => !!labelled('Order the banners is assigned to Sara Iqbal')))
await typeInto('New todo', 'Draft the FAQ')
await click(button('Assign to'))
await click(menuStarting('Omar Farooq'))
await submit(labelled('New todo'))
const sharedTodo = captured.inserts.filter((i) => i.table === 'todos').at(-1)?.rows[0]
check('…add to it, for someone on it', sharedTodo?.title === 'Draft the FAQ' && sharedTodo.list_id === 'tl-launch' && sharedTodo.assignee_id === 'p-omar',
  JSON.stringify(sharedTodo))
await waitFor(() => !!todoRow('Draft the FAQ'))
await typeInto('New todo', 'Unsent')
await click(button('Assign to'))
await click(menuStarting('Omar Farooq'))
await click(labelled('List'))
await click(menuStarting('Work'))
await submit(labelled('New todo'))
check('a todo put on a list of your own instead is nobody’s', captured.inserts.filter((i) => i.table === 'todos').at(-1)?.rows[0].assignee_id === null)

// Live: Omar renames one while Sara has the list open.
table('todos').find((t) => t.id === 'td-omar-banners')!.title = 'Order the big banners'
emitRealtime('todos:p-sara')
check('what others change shows up by itself', await waitFor(() => !!todoRow('Order the big banners'), 3000))

await click(labelled('People on Launch'))
check('you see who is on it, and who shares it, but take nobody off', text().includes('Omar Farooq shares this list') && !labelled('People'))
await choose('Add people', 'Amna Khan')
check('…and add people', captured.rpcs.some((r) => r.name === 'todo_list_add_people' && r.args?.p_list === 'tl-launch' && String(r.args?.p_people) === 'p-amna') &&
  await waitFor(() => (table('todo_lists').find((l) => l.id === 'tl-launch')!.shared_with as string[]).includes('p-amna')))
await click(document.querySelector('.MuiBackdrop-root'))
await click(button('List options for Launch'))
check('…nor rename or delete it', !menuStarting('Rename') && !menuStarting('Delete list'))
await click(menuStarting('Leave list'))
await click(button('Leave list', dialog()!))
check('…but you can leave it', captured.rpcs.some((r) => r.name === 'todo_list_leave' && r.args?.p_list === 'tl-launch') &&
  await waitFor(() => heading() === 'Inbox' && !views().includes('tl-launch'), 5000))

// Sharing a list of your own.
await openView('tl-work', 'Work')
await click(button('Share Work'))
await choose('People', 'Omar Farooq')
check('you share a list by adding people', captured.rpcs.some((r) => r.name === 'todo_list_add_people' && r.args?.p_list === 'tl-work' && String(r.args?.p_people) === 'p-omar') &&
  await waitFor(() => !!labelled('People on Work')))
await click(document.querySelector('.MuiPopover-paper .MuiChip-deleteIcon'))
check('…and take them off', lastUpdate('todo_lists')?.values.shared_with?.toString() === '' && await waitFor(() => !!button('Share Work') || !labelled('People on Work')))
await choose('People', 'Omar Farooq')
await waitFor(() => !!labelled('People on Work'))
await click(document.querySelector('.MuiBackdrop-root'))
await click(button('List options for Work'))
await click(menuStarting('Delete list'))
check('deleting a shared list says where its todos go', !!dialog()?.textContent?.includes('whoever added it'))
await click(button('Cancel', dialog()!))

reset()
signInAs(PEOPLE.viewer)
await mountApp('/todos')
check('someone else sees their lists, not yours', await waitFor(() => views().join() === 'inbox,today,tomorrow,week,tl-omar,tl-launch', 5000), views().join())
await openView('tl-launch', 'Launch')
await waitFor(() => !!button('Show 1 done'), 5000)
await click(button('More for Order the banners'))
check('whoever is on a list can delete its todos', !!labelled('Delete Order the banners'))

// Being told: a list shared, a todo assigned.
reset()
signInAs(PEOPLE.member)
table('notifications').splice(0, 99,
  { id: 'n-list', recipient_id: 'p-sara', actor_id: 'p-omar', kind: 'list_shared', issue_id: null, comment_id: null, list_id: 'tl-launch', todo_id: null,
    detail: 'Launch', read_at: null, created_at: '2026-10-20T10:00:00Z' },
  { id: 'n-todo', recipient_id: 'p-sara', actor_id: 'p-omar', kind: 'todo_assigned', issue_id: null, comment_id: null, list_id: 'tl-launch', todo_id: 'td-omar-banners',
    detail: 'Order the banners', read_at: null, created_at: '2026-10-20T11:00:00Z' })
await mountApp('/dashboard')
await click(button('Notifications (2 unread)'))
check('the bell says a list was shared with you, and a todo assigned to you', text().includes('Omar Farooq shared the list “Launch” with you') &&
  text().includes('Omar Farooq assigned you the todo “Order the banners”'))
await click([...document.querySelectorAll('.MuiPopover-paper .MuiListItemButton-root')].find((b) => b.textContent?.includes('assigned you')))
check('…opening its list', await waitFor(() => location.pathname === '/todos' && location.search === '?list=tl-launch' && heading() === 'Launch', 5000))
check('…which reads everything about that list', await waitFor(() => !!button('Notifications')))

// ---------------- notifications ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/dashboard')
check('the bell counts unread notifications', !!labelled('Notifications (1 unread)', document) || !!button('Notifications (1 unread)'))
check('…and listens for new ones', captured.channels.includes('notifications:p-sara'))
await click(button('Notifications (1 unread)'))
check('it says who did what, on which issue', text().includes('Amna Khan commented') && text().includes('WEB-2 · Hero banner'))
check('…quoting the comment', text().includes('“Use the new photo”'))
await click([...document.querySelectorAll('.MuiPopover-paper .MuiListItemButton-root')].find((b) => b.textContent?.includes('commented')))
check('opening one marks it read', captured.updates.some((u) => u.table === 'notifications' && typeof u.values.read_at === 'string' &&
  JSON.stringify(u.filters) === '[["id","in",["n-1"]]]'))
check('…and opens the issue where you are', location.pathname === '/dashboard' && location.search === '?issue=WEB-2')
await settleLazy()
check('…in the dialog', await waitFor(() => dialog()?.textContent?.includes('Hero banner')))

reset()
table('notifications').push({ ...table('notifications')[0], id: 'n-2', kind: 'assigned', issue_id: 'i-web-5' },
  { ...table('notifications')[0], id: 'n-3', kind: 'mentioned', issue_id: 'i-web-5' })
// More activity than a tab holds, all newer than the mention.
for (let i = 0; i < 45; i++) {
  table('notifications').push({ ...table('notifications')[0], id: `n-old-${i}`, kind: 'status_changed', detail: 'Done',
    read_at: '2026-10-16T12:00:00Z', created_at: '2026-10-15T09:00:00Z' })
}
table('notifications').find((n) => n.id === 'n-3')!.created_at = '2026-10-01T09:00:00Z'
signInAs(PEOPLE.member)
await mountApp('/dashboard')
const bellTab = (name: string) => [...document.querySelectorAll('.MuiPopover-paper [role="tab"]')].find((t) => t.textContent === name)
const bellRows = () => [...document.querySelectorAll('.MuiPopover-paper .MuiListItemButton-root')].map((r) => r.textContent ?? '')
await click(button('Notifications (3 unread)'))
check('the bell counts both tabs, and each tab its own', !!bellTab('Activity (2)') && !!bellTab('Mentions (1)'))
check('Activity comes first, without mentions', bellTab('Activity (2)')?.getAttribute('aria-selected') === 'true' &&
  bellRows().length === 40 && !bellRows().some((r) => r.includes('mentioned you')))
await click(bellTab('Mentions (1)'))
check('Mentions has only mentions, however much activity is newer', bellRows().length === 1 && bellRows()[0].includes('Amna Khan mentioned you'))
check('…with nothing read to clear', (button('Clear read') as HTMLButtonElement).disabled)
await click(bellTab('Activity (2)'))
await click(button('Mark all read'))
check('mark all read updates only your unread ones, in the tab shown', captured.updates.some((u) => u.table === 'notifications' &&
  JSON.stringify(u.filters) === '[["recipient_id","eq","p-sara"],["kind","neq","mentioned"],["read_at","is",null]]'))
check('…leaving the mention unread', !!button('Notifications (1 unread)') && !!bellTab('Activity') && !!bellTab('Mentions (1)'))
await click(button('Clear read'))
check('clear read deletes every read one of yours in that tab, for good', captured.deletes.some((d) => d.table === 'notifications' &&
  JSON.stringify(d.filters) === '[["recipient_id","eq","p-sara"],["kind","neq","mentioned"],["read_at","not",["is",null]]]'),
  JSON.stringify(captured.deletes))
check('…and they leave the list at once', !bellRows().length && text().includes('No activity yet'))
await click(bellTab('Mentions (1)'))
await click(button('Mark all read'))
check('mentions are marked read on their own', captured.updates.some((u) => u.table === 'notifications' &&
  JSON.stringify(u.filters) === '[["recipient_id","eq","p-sara"],["kind","eq","mentioned"],["read_at","is",null]]') && !!button('Notifications'))
await click(button('Clear read'))
check('…and cleared on their own', captured.deletes.some((d) => d.table === 'notifications' &&
  JSON.stringify(d.filters) === '[["recipient_id","eq","p-sara"],["kind","eq","mentioned"],["read_at","not",["is",null]]]') &&
  !table('notifications').some((n) => n.recipient_id === 'p-sara') && text().includes('No mentions yet'))

done()
