// Triage and the Worklog give work no status: what the lists, the issue and
// its status field show instead, closing it there, and what happens on the
// way to the Board and back.
import { setupDom, reporter, text, button, click, menuItem, freezeToday, waitFor, field, options, labelled } from './setup'
setupDom()

const { mountApp } = await import('./app')
const { reset, signInAs, captured, table, PEOPLE, TODAY } = await import('./mockSupabase')
const { isWaiting, statusLabel } = await import('../src/lib/issues')
type ProjectStatus = import('../src/lib/types').ProjectStatus

const { check, done } = reporter()
freezeToday(TODAY)

const list = (name: string) => document.querySelector(`[data-list="${name}"]`)
const row = (key: string) => document.querySelector(`[data-issue="${key}"]`)
const lastUpdate = () => captured.updates.filter((u) => u.table === 'issues').at(-1)
const updates = () => captured.updates.filter((u) => u.table === 'issues').length
const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent).join()
const stored = (id: string) => table('issues').find((i) => i.id === id)!
const view = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) => field('Status', d))
const status = () => (view() ? field('Status', view()!) : null)
const combo = () => status()?.querySelector('[role="combobox"]')
const openStatus = async () => {
  combo()?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await waitFor(() => options().length > 0)
}
const moveTo = async (place: string) => {
  await click(button('More actions', view()!))
  await click(menuItem('Move…'))
  await click([...document.querySelectorAll('[aria-label="Move to"] label')].find((l) => l.textContent === place)?.querySelector('input'))
  await click(button('Move'))
}
const confirming = () => [...document.querySelectorAll('[role="dialog"]')].find((d) => /to Worklog\?|to Triage\?/.test(d.textContent ?? '')) as HTMLElement | undefined

// ---------------- the rule ----------------
const todo = { id: 't', name: 'To Do', category: 'todo' } as ProjectStatus
const finished = { id: 'd', name: 'Done', category: 'done' } as ProjectStatus
check('open work in Triage or the Worklog waits: its place is its status',
  isWaiting({ place: 'worklog' }, todo) && statusLabel({ place: 'triage' }, todo) === 'Triage' && statusLabel({ place: 'worklog' }, todo) === 'Worklog')
check('…on the Board or in a cycle it has its own, and so does closed work anywhere',
  statusLabel({ place: 'board' }, todo) === 'To Do' && statusLabel({ place: 'worklog' }, finished) === 'Done')

const listed = () => [...document.querySelectorAll('tbody [data-issue], tr[data-issue]')].map((r) => r.getAttribute('data-issue')).sort().join()
reset()
Object.assign(table('issues').find((i) => i.id === 'i-web-6')!, { status_id: 'st-web-done', resolved_at: '2026-10-16T10:00:00Z' })
signInAs(PEOPLE.member)
await mountApp('/issues?statuses=st-web-todo,st-web-done')
check('a status filter leaves waiting work out, not what was closed there', await waitFor(() => listed() === 'WEB-3,WEB-4,WEB-6'), listed())
await mountApp('/issues?projects=pr-web&categories=todo')
check('…but “not started” keeps it', await waitFor(() => listed() === 'WEB-1,WEB-4,WEB-5'), listed())

// ---------------- lists ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/worklog')
await waitFor(() => !!list('Worklog')?.textContent?.includes('Pricing page'))
check('the Worklog\'s rows show no status; a cycle\'s do', !row('WEB-5')?.textContent?.includes('To Do') && !!row('WEB-2')?.textContent?.includes('In Progress'))
await click(button('Move WEB-5'))
check('a manager closes work there from its menu', menuItems().includes('Done') && !menuItems().includes('In Progress'), menuItems())
await click(menuItem('Done'))
check('…and it leaves the Worklog', stored('i-web-5').status_id === 'st-web-done' && stored('i-web-5').place === 'worklog' &&
  await waitFor(() => !list('Worklog')?.textContent?.includes('Pricing page')), JSON.stringify(lastUpdate()))
await click(button('Move WEB-2'))
check('work in a cycle isn\'t closed from here', !menuItems().includes('Done'), menuItems())
let n = updates()
await click(menuItem('Worklog'))
check('sending started work back asks first, saying what it loses', await waitFor(() => !!confirming()) && !!confirming()?.textContent?.includes('Move WEB-2 to Worklog?') &&
  !!confirming()?.textContent?.includes('In Progress') && updates() === n, confirming()?.textContent ?? '')
await click(button('Cancel', confirming()!))
check('…and leaves it alone if not', await waitFor(() => !confirming()) && updates() === n && stored('i-web-2').place === 'cycle')
await click(button('Move WEB-2'))
await click(menuItem('Worklog'))
await waitFor(() => !!confirming())
await click(button('Move to Worklog', confirming()!))
check('…or moves it, without its status', await waitFor(() => !!list('Worklog')?.textContent?.includes('Hero banner')) &&
  stored('i-web-2').status_id === 'st-web-todo' && !row('WEB-2')?.textContent?.includes('In Progress'))
await click(button('Move WEB-6'))
n = updates()
await click(menuItem('Triage'))
check('what has no status to lose just moves', await waitFor(() => updates() > n) && !confirming())

reset()
signInAs(PEOPLE.admin)
await mountApp('/issues')
await waitFor(() => text().includes('Pricing page'))
const rowOf = (title: string) => [...document.querySelectorAll('tr')].find((r) => r.textContent?.includes(title))
check('the issues list says where waiting work is, in place of a status', !!rowOf('Pricing page')?.textContent?.includes('Worklog') &&
  !rowOf('Pricing page')?.textContent?.includes('To Do') && !!rowOf('Hero banner')?.textContent?.includes('In Progress'), rowOf('Pricing page')?.textContent ?? '')

// ---------------- the issue ----------------
reset()
signInAs(PEOPLE.admin)
const agesShown = () => view()?.querySelector('[data-ages]')?.textContent ?? null
Object.assign(stored('i-web-5'), { status_since: new Date(Date.now() - 9 * 86_400_000).toISOString() })
await mountApp('/projects/WEB?issue=WEB-5')
await waitFor(() => !!status())
check('the issue says how long it has waited there', agesShown() === 'In Worklog: 9 days', String(agesShown()))
check('the issue\'s status field says where it waits', combo()?.textContent === 'Worklog' && !!status()?.textContent?.includes('No status until it’s planned'), status()?.textContent ?? '')
await openStatus()
check('…and offers only closing it', options().map((o) => o.textContent).join() === 'Worklog,Close asDone', options().map((o) => o.textContent).join())
await click(options().find((o) => o.textContent === 'Close asDone')!)
check('closing it gives it the done status', await waitFor(() => combo()?.textContent === 'Done') && lastUpdate()?.values.status_id === 'st-web-done')
check('…and it ages no more', agesShown() === null, String(agesShown()))
await openStatus()
check('…and offers reopening', options().some((o) => o.textContent === 'Reopen inWorklog'), options().map((o) => o.textContent).join())
await click(options().find((o) => o.textContent === 'Reopen inWorklog')!)
check('…which leaves it waiting again', await waitFor(() => combo()?.textContent === 'Worklog') && stored('i-web-5').resolved_at === null)
await moveTo('Cycle 1 (current)')
check('planned, it starts at the first To Do status, with the whole workflow', await waitFor(() => combo()?.textContent === 'To Do'))
check('…and its age starts', await waitFor(() => agesShown() === 'In this status: TodayAge: Today'), String(agesShown()))
await openStatus()
check('…each of the project\'s statuses offered', options().length === 4, options().map((o) => o.textContent).join())
await click(options().find((o) => o.textContent === 'In Progress')!)
await waitFor(() => combo()?.textContent === 'In Progress')
await moveTo('Worklog')
check('moved back from the issue, it asks too', await waitFor(() => !!confirming()))
await click(button('Move to Worklog', confirming()!))
check('…and its status goes', await waitFor(() => combo()?.textContent === 'Worklog') && await waitFor(() => !document.querySelector('[aria-label="Move to"]')))
check('…its age too, until it is planned again', await waitFor(() => agesShown() === 'In Worklog: Today') && stored('i-web-5').active_since === null, String(agesShown()))

reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB?issue=WEB-1')
await waitFor(() => !!status())
check('an epic says how far its issues are', !!status()?.textContent?.includes('0 of 1 issues done'), status()?.textContent ?? '')

reset()
table('issues').find((i) => i.id === 'i-web-5')!.place = 'triage'
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB?issue=WEB-5')
await waitFor(() => !!status())
check('in Triage nothing is closed: it\'s accepted or declined', combo()?.textContent === 'Triage' && combo()?.getAttribute('aria-disabled') === 'true' &&
  !!status()?.textContent?.includes('No status until it’s accepted'), status()?.textContent ?? '')

reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB?issue=WEB-5')
await waitFor(() => !!status())
check('a member doesn\'t close work in the Worklog', combo()?.textContent === 'Worklog' && combo()?.getAttribute('aria-disabled') === 'true')
check('…but edits the rest', !!labelled('Effort', view()!) || !!field('Priority', view()!))
await mountApp('/projects/WEB/worklog')
await waitFor(() => !!button('Move WEB-5'))
await click(button('Move WEB-5'))
check('…nor from its menu', !menuItems().includes('Done'), menuItems())

done()
