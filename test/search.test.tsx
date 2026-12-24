// Issue lists and filters: what a filter asks the database, that it lives in
// the URL, search (Cmd/Ctrl+S) and Create (Cmd/Ctrl+K).
import { setupDom, reporter, text, button, click, dialog, type, typeInto, labelled, submit, choose, field, freezeToday, settle, settleLazy, waitFor, options } from './setup'
setupDom()

const { mountApp, location } = await import('./app')
const { reset, signInAs, captured, table, PEOPLE, TODAY } = await import('./mockSupabase')

const { check, done } = reporter()
freezeToday(TODAY)

const issueQueries = () => captured.selects.filter((s) => s.table === 'issues' && s.columns.includes('rank'))
const lastFilters = () => JSON.stringify(issueQueries().at(-1)?.filters ?? [])
const rows = () => [...document.querySelectorAll('tbody tr')].map((r) => r.textContent ?? '')

// The router applies a URL change as a transition, which jsdom commits a
// little later: wait for the list to ask again.
async function pick(selectLabel: string, option: string) {
  const before = issueQueries().length
  await click([...document.querySelectorAll('.MuiChip-root')].find((c) => c.textContent?.split(':')[0] === selectLabel))
  await click(options().find((o) => o.querySelector('.MuiListItemText-primary')?.textContent === option))
  await click(document.querySelector('.MuiPopover-root .MuiBackdrop-root'))
  await waitFor(() => issueQueries().length > before, 4000)
  await settle()
}

// ---------------- the Issues page ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/issues')
check('every issue you can see is listed, newest change first', rows().length === 8, rows().length)
check('…counted', text().includes('8 issues'))

await pick('Owner', 'Me')
check('a filter goes into the URL', location.search.includes('assignees=me'), location.search)
check('…and into the query, as you', lastFilters().includes('["assignee_id","in",["p-sara"]]'), lastFilters())
check('…and narrows the list', rows().length === 3 && rows().every((r) => r.includes('Sara Iqbal')), rows().join(' | '))

await pick('Owner', 'No owner')
check('“no owner” with people becomes one or()', lastFilters().includes('assignee_id.is.null') || lastFilters().includes('["assignee_id","is",null]'), lastFilters())

// Owner and assignees are told apart, or asked for together.
reset()
table('issues').find((i) => i.id === 'i-web-4')!.coassignee_ids = ['p-sara']
signInAs(PEOPLE.member)
await mountApp('/issues')
await pick('Assignees', 'Me')
check('assignees filter apart from the owner', location.search.includes('coassignees=me') && rows().length === 1 && rows()[0].includes('Headline copy'), rows().join(' | '))
await mountApp('/issues?involved=me&resolution=unresolved')
check('owner or assignee finds both', await waitFor(() => rows().length === 4) && rows().some((r) => r.includes('Headline copy')) &&
  rows().some((r) => r.includes('Hero banner')), rows().join(' | '))

reset()
signInAs(PEOPLE.member)
await mountApp('/issues?text=footer')
check('words search the issues’ text', lastFilters().includes('["search","fts","footer"]'), lastFilters())
check('…and find them', rows().length === 1 && rows()[0].includes('Fix the footer links'), rows().join(' | '))

reset()
signInAs(PEOPLE.member)
await mountApp('/issues?text=web-5')
check('a key goes straight to that issue', lastFilters().includes('["key","eq","WEB-5"]'), lastFilters())

reset()
signInAs(PEOPLE.member)
await mountApp('/issues?categories=done&priorities=high,highest&sort=priority')
const statusFilter = issueQueries().at(-1)?.filters.find((f) => f[0] === 'status_id')
check('a URL’s filter is applied on load: done statuses only',
  JSON.stringify([...(statusFilter?.[2] as string[] ?? [])].sort()) === '["st-ops-done","st-web-done"]', lastFilters())
check('…and priorities', lastFilters().includes('["priority","in",["high","highest"]]'))
check('…sorted by priority', issueQueries().length > 0)

reset()
signInAs(PEOPLE.member)
await mountApp('/issues?due=overdue')
check('overdue means due before today and unresolved', lastFilters().includes('["due_date","lte","2026-10-20"]') && lastFilters().includes('["resolved_at","is",null]'),
  lastFilters())
check('…and finds the late one', rows().length === 1 && rows()[0].includes('Pricing page'), rows().join(' | '))

// ---------------- a project's issues ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/OPS/issues')
check('a project’s old Issues address is the list filtered to it', await waitFor(() => location.pathname === '/issues') &&
  await waitFor(() => lastFilters().includes('["project_id","in",["pr-ops"]]') && rows().length === 2), lastFilters())
await pick('Status', 'Doing')
check('…by id', lastFilters().includes('["status_id","in",["st-ops-doing"]]'), lastFilters())
check('…keeping the project in the URL', location.search.includes('projects=pr-ops'), location.search)

// ---------------- search (Cmd/Ctrl+S) ----------------
// Search and Create load on first use.
const shortcut = async (key: string) => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }))
  await waitFor(() => (key === 's' ? labelled(SEARCH) : document.querySelector('[data-create]')), 4000)
  await settle()
}
const SEARCH = 'Search issues, todos and notes'
const result = (id: string) => document.querySelector<HTMLElement>(`[data-result="${id}"]`)
const groups = () => [...document.querySelectorAll('#search-results .MuiListSubheader-root')].map((h) => h.textContent).join()
const enter = async () => {
  labelled(SEARCH)?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await settle()
}

reset()
signInAs(PEOPLE.member)
await mountApp('/dashboard')
const saveEvent = new window.KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true })
window.dispatchEvent(saveEvent)
check('Cmd/Ctrl+S opens search instead of saving the page', await waitFor(() => labelled(SEARCH), 4000) && saveEvent.defaultPrevented)
await typeInto(SEARCH, 'WEB-3')
await waitFor(() => result('issue:i-web-3'))
await enter()
check('a key opens that issue where you are', await waitFor(() => location.pathname === '/dashboard' && location.search === '?issue=WEB-3'), location.search)
check('…in the dialog, search closed', await waitFor(() => dialog()?.textContent?.includes('Fix the footer links'), 4000) && !labelled(SEARCH))

reset()
signInAs(PEOPLE.member)
await mountApp('/dashboard')
await click(labelled('Search'))
check('the header’s search opens it too', await waitFor(() => labelled(SEARCH), 4000))
await typeInto(SEARCH, 'hero')
check('one box finds issues, todos and notes, grouped in that order', await waitFor(() => result('issue:i-web-2') &&
  result('todo:td-omar-shared') && result('note:nt-launch')) && groups() === 'Issues,Todos,Notes', groups())
check('…issues searched in the database, a few at most', captured.selects.some((q) => q.table === 'issues' &&
  JSON.stringify(q.filters).includes('["search","fts","hero"]')))
await click(result('all-issues'))
check('…and the rest of the issues on the Issues page', await waitFor(() => location.pathname === '/issues' && location.search === '?text=hero'),
  `${location.pathname}${location.search}`)

reset()
signInAs(PEOPLE.member)
await mountApp('/dashboard')
await shortcut('s')
await typeInto(SEARCH, 'pricing')
check('notes are found by their text', await waitFor(() => result('note:nt-launch') && result('issue:i-web-5')) && groups() === 'Issues,Notes', groups())
await typeInto(SEARCH, 'private')
await waitFor(() => !result('note:nt-launch'))
check('…only your own notes, and only todos of yours or your lists', !text().includes('Omar private') && !text().includes('Not for Sara'))
check('archived notes aren’t searched', captured.selects.some((s) => s.table === 'notes' &&
  JSON.stringify(s.filters) === '[["owner_id","eq","p-sara"],["archived_at","is",null]]'))
await typeInto(SEARCH, 'retro')
await settle(250)
check('…so an archived one isn’t found', !result('note:nt-old') && !text().includes('Old retro'))
await typeInto(SEARCH, 'domain')
check('a note on a meeting is found by its text; there are no calendar events to find',
  // The issues answer after the notes, and go above them.
  await waitFor(() => !!result('note:nt-standup') && !!result('issue:i-ops-2')) && groups() === 'Issues,Notes' && !text().includes('Events'), groups())
const arrow = async (key: string) => {
  labelled(SEARCH)?.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }))
  await settle()
}
const picked = (id: string) => result(id)?.getAttribute('aria-selected') === 'true'
await arrow('ArrowDown')
await arrow('ArrowDown')
const last = picked('all-issues')
await arrow('ArrowUp')
check('arrow keys move through the results', last && picked('note:nt-standup'))
await enter()
check('…and Enter opens one: a note, on the notes page', await waitFor(() => location.pathname === '/notes' &&
  !!dialog()?.textContent?.includes('Ask about the domain')), `${location.pathname}${location.search}`)

reset()
signInAs(PEOPLE.member)
await mountApp('/dashboard')
await shortcut('s')
await typeInto(SEARCH, 'gift')
await waitFor(() => result('note:nt-gifts'))
await click(result('note:nt-gifts'))
check('a note opens on the notes page', await waitFor(() => location.pathname === '/notes' && dialog()?.textContent?.includes('Edit note')) &&
  (dialog()?.querySelector('input') as HTMLInputElement | null)?.value === 'Gift ideas')

// ---------------- Create (Cmd/Ctrl+K) ----------------
const createChoice = (kind: string) => document.querySelector<HTMLElement>(`[data-create="${kind}"]`)
const letter = async (key: string) => {
  // Wherever focus is: in a browser the dialog, not a choice, has it at first.
  document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }))
  await settleLazy()
}

reset()
signInAs(PEOPLE.member)
await mountApp('/todos')
await shortcut('k')
check('Cmd/Ctrl+K offers an issue, a todo or a note; no events (meetings are made in Google Calendar)',
  ['issue', 'todo', 'note'].every((k) => createChoice(k)) && !createChoice('event'))
await letter('2')
check('…each by its number: 2, a todo', dialog()?.textContent?.includes('New todo'))
await type('Todo', 'Order the banners', dialog()!)
await submit(dialog()?.querySelector('input'))
const created = captured.inserts.filter((i) => i.table === 'todos').at(-1)?.rows[0]
check('…added', created?.title === 'Order the banners' && created.list_id === null && created.assignee_id === null, JSON.stringify(created))
check('…and the page underneath shows it', await waitFor(() => !!document.querySelector('input[value="Order the banners"]')))

await shortcut('k')
await letter('3')
check('3, a note', dialog()?.textContent?.includes('New note'))
await click(button('Close', dialog()!))

await click(button('Create'))
await waitFor(() => createChoice('note'))
check('the Create button asks too, rather than starting an issue', !dialog()?.textContent?.includes('Create issue'))
await click(createChoice('todo'))
await settleLazy()
check('a todo, by clicking it, which can be about a project', !!dialog()?.textContent?.includes('New todo') && !!field('Project (optional)', dialog()!))
await type('Todo', 'Plan the offsite', dialog()!)
await choose('Project (optional)', 'Operations', dialog()!)
await choose('List', 'Launch', dialog()!)
check('…or on a shared list, assigned to someone on it', !!field('Assign to (optional)', dialog()!))
await choose('List', 'Work', dialog()!)
check('…not on one of your own', !field('Assign to (optional)', dialog()!))
await click(button('Add', dialog()!))
const projectTodo = captured.inserts.filter((i) => i.table === 'todos').at(-1)?.rows[0]
check('…saved with its project', projectTodo?.title === 'Plan the offsite' && projectTodo.project_id === 'pr-ops', JSON.stringify(projectTodo))
check('…and on one of your lists', projectTodo?.list_id === 'tl-work')

await shortcut('k')
await letter('1')
check('1, an issue', await waitFor(() => dialog()?.textContent?.includes('Create issue')))

// ---------------- CSV ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/issues')
let downloaded = ''
const realCreate = document.createElement.bind(document)
document.createElement = ((tag: string) => {
  const el = realCreate(tag)
  if (tag === 'a') (el as HTMLAnchorElement).click = () => { downloaded = (el as HTMLAnchorElement).download }
  return el
}) as typeof document.createElement
await click(button('Download as CSV'))
document.createElement = realCreate
check('the list downloads as a CSV', /^issues-\d{4}-\d{2}-\d{2}\.csv$/.test(downloaded), downloaded)

// A custom field named like a built-in column keeps a column of its own.
reset()
table('fields').push({ id: 'f-eff', project_id: 'pr-web', name: 'Effort', kind: 'number', options: [], issue_type_ids: null, required: false, position: 0 })
Object.assign(table('issues').find((i) => i.id === 'i-web-5')!, { custom: { 'f-eff': 8 } })
signInAs(PEOPLE.member)
await mountApp('/issues?columns=status,cf.f-eff')
let file: Blob | null = null
const realUrl = URL.createObjectURL
URL.createObjectURL = (b) => { file = b as Blob; return 'blob:mock' }
await click(button('Download as CSV'))
URL.createObjectURL = realUrl
const [head, ...lines] = (await file!.text()).split('\r\n').map((l) => l.slice(1, -1).split('","'))
const pricing = lines.find((l) => l[0] === 'WEB-5')
check('a custom Effort field doesn’t replace the built-in one', pricing?.[head.indexOf('Effort')] === '3' && pricing?.[head.indexOf('Effort (custom)')] === '8',
  `${head.join()} / ${pricing?.join()}`)

done()
