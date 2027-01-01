// The worklog, the Board and cycles: what each shows, who moves issues
// between them (admins and managers; members propose to Triage), moving
// cards across the board's columns (by each card's menu, as on a phone), and
// a cycle's own board.
import { setupDom, reporter, text, button, click, dialog, type, typeInto, choose, labelled, submit, menuItem, freezeToday, waitFor, settleLazy, field, options } from './setup'
setupDom()

const { mountApp, location } = await import('./app')
const { reset, signInAs, captured, failNext, table, PEOPLE, TODAY } = await import('./mockSupabase')

const { check, done } = reporter()
freezeToday(TODAY)

const column = (name: string) => document.querySelector(`[data-column="${name}"]`)
const columns = () => [...document.querySelectorAll('[data-column]')].map((c) => c.getAttribute('data-column')).join()
const list = (name: string) => document.querySelector(`[data-list="${name}"]`)
const lastUpdate = (t: string) => captured.updates.filter((u) => u.table === t).at(-1)
const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent).join()
const group = (name: string) => document.querySelector(`[data-group="${name}"]`)
const groups = () => [...document.querySelectorAll('[data-group]')].map((g) => g.getAttribute('data-group')).join()
// The cycle select's options carry a second line (state or dates).
const pickCycle = async (name: string) => {
  field('Cycle')?.querySelector('[role="combobox"]')?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await waitFor(() => options().length > 0)
  await click(options().find((o) => o.querySelector('p')?.textContent === name))
}
// The dialog that asks who owns what's being planned, and picking someone there.
const asking = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) => d.textContent?.includes('Who owns'))
const pickOwner = async (root: ParentNode, name: string) => {
  const input = field('Owner', root)?.querySelector('input')
  input?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await click(input)
  await waitFor(() => options().length > 0)
  await click(options().find((o) => o.textContent?.includes(name)))
}
const closeMenu = async () => {
  document.querySelector('[role="menu"]')?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await waitFor(() => !document.querySelector('[role="menu"]'))
}

// ---------------- a cycle ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles')
check('Cycles opens on the current cycle, its goal and how far along it is', await waitFor(() => text().includes('Hero banner')) &&
  !!document.querySelector('[data-cycle="Cycle 1"]') && text().includes('Ship the hero') && text().includes('1 of 2 done') &&
  text().includes('2 of 7 effort'), text().slice(0, 400))
const segments = () => [...document.querySelectorAll<HTMLElement>('[data-segment]')].map((x) => `${x.dataset.segment}:${x.style.flexGrow}`).join()
check('…its bar coloured by status category: done green, in progress blue, to do gray',
  segments() === 'done:1,in_progress:1' && text().includes('1 in progress') &&
  !!document.querySelector('[role="img"][aria-label="1 done, 1 in progress, 0 to do"]'), segments())
check('…as a list grouped by status, in workflow order, by default',
  groups() === 'In Progress,Done' && !!group('In Progress')?.textContent?.includes('Hero banner') &&
  !!group('Done')?.textContent?.includes('Fix the footer links') && !column('In Progress') &&
  button('List')?.getAttribute('aria-pressed') === 'true', groups())
check('…the bar picks the cycle: upcoming, current, then past', !!field('Cycle') && !text().includes('rolls into the next') && !button('Change'))
await choose('Group by', 'Owner')
check('…or grouped by owner, each in status order', groups() === 'Sara Iqbal,No owner' &&
  !!group('Sara Iqbal')?.textContent?.includes('Hero banner'), groups())
await choose('Group by', 'Epic')
check('…or by epic', groups().includes('No epic') && groups().split(',').length >= 2, groups())
await choose('Group by', 'Status')
await click(button('Move WEB-2'))
check('…each row with the card\'s menu', menuItems().includes('In Review') && menuItems().includes('To the top'), menuItems())
await closeMenu()
await click(button('Board'))
check('…or on the board, remembered in this browser', await waitFor(() => !!column('In Progress')) && !group('In Progress') &&
  window.localStorage.getItem('elevance.work.cycle-view') === 'board')
check('…its issues in the board\'s columns',
  !!column('In Progress')?.textContent?.includes('Hero banner') && !!column('Done')?.textContent?.includes('Fix the footer links'))
check('…sub-tasks within their issues, not as cards', !text().includes('Headline copy'))
await click(button('Show sub-tasks'))
check('…opened all at once within them, still not as cards', await waitFor(() => !!document.querySelector('[data-issue="WEB-2"] [data-subtask="WEB-4"]')) &&
  !document.querySelector('[data-issue="WEB-4"]') && !column('To Do')?.textContent?.includes('Headline copy') &&
  button('Show sub-tasks')?.getAttribute('aria-pressed') === 'true' && location.search.includes('subtasks=yes'), location.search)
await click(button('Show sub-tasks'))
check('…and folded all at once', await waitFor(() => !document.querySelector('[data-subtask]')) && !location.search.includes('subtasks'), location.search)
const cards = column('In Progress')?.querySelector('[data-cards]')
check('…each column one container: its heading, its cards (what scrolls), Create at the foot',
  !!column('In Progress')?.textContent?.startsWith('In Progress') && !!cards?.querySelector('[data-issue]') &&
  !column('To Do')?.querySelector('[data-cards]')?.textContent?.includes('Create issue') && !!column('To Do')?.textContent?.endsWith('Create issue'), column('To Do')?.textContent)
check('…but not what is outside the cycle', !text().includes('Pricing page') && !text().includes('Launch the new site'))
check('it reads only the cycle\'s issues',
  captured.selects.some((s) => s.table === 'issues' && JSON.stringify(s.filters).includes('["cycle_id","eq","cy-1"]')))
check('it listens for other people\'s changes', captured.channels.includes('board:pr-web:cy-1'))
check('a column shows its count against its WIP limit', text().includes('1 / 2'))

// A click anywhere on a card opens it, not only on its title.
await click(column('In Progress')?.querySelector('[data-issue="WEB-2"]'))
check('a click on a card opens the issue', await waitFor(() => location.search.includes('issue=WEB-2') && !!dialog()), location.search)
await settleLazy()
await click(button('Close', dialog()!))
await waitFor(() => !dialog())

await click(button('Move WEB-2'))
check('a member\'s card menu moves it across the board, not elsewhere', menuItems().includes('In Review') && !menuItems().includes('Worklog'),
  menuItems())
await click(menuItem('In Review'))
const move = lastUpdate('issues')
check('a card\'s menu moves it to another column', move?.values.status_id === 'st-web-review' && typeof move.values.rank === 'number' &&
  JSON.stringify(move.filters) === '[["id","eq","i-web-2"]]', JSON.stringify(move))
check('…and it shows there at once', !!column('In Review')?.textContent?.includes('Hero banner'))

failNext('issues.update', { code: '42501', message: 'new row violates row-level security policy for table "issues"' })
await click(button('Move WEB-3'))
await click(menuItem('To Do'))
check('a refused move goes back, and says why',
  !!column('Done')?.textContent?.includes('Fix the footer links') && text().includes("You don't have permission to do that."))

await typeInto('Filter this board', 'footer')
check('the quick filter narrows the cards', !text().includes('Hero banner') && text().includes('Fix the footer links'))
await typeInto('Filter this board', '')
// As seen: an avatar group lays its avatars out in reverse (row-reverse).
const avatars = () => [...[...document.querySelectorAll('.MuiAvatarGroup-root button[aria-label^="Only "]')].reverse(),
  ...document.querySelectorAll('button[aria-label="Only no owner"]')].map((b) => b.getAttribute('aria-label')).join()
check('the board filters by person, as Jira: you first, then by name, No owner last; no “Only my issues”',
  avatars() === 'Only Sara Iqbal,Only Amna Khan,Only no owner' && !button('Only my issues'), avatars())
await click(button('Only Sara Iqbal'))
check('…your avatar keeps yours', text().includes('Hero banner') && !text().includes('Fix the footer links') &&
  button('Only Sara Iqbal')?.getAttribute('aria-pressed') === 'true')
await click(button('Only no owner'))
check('…and No owner adds what nobody has', text().includes('Hero banner') && text().includes('Fix the footer links'))
await click(button('Only Sara Iqbal'))
await click(button('Only no owner'))
await choose('Group by', 'Owner')
check('lanes by owner', text().includes('Sara Iqbal (1)') && text().includes('No owner (1)') && !text().includes('Amna Khan ('))

// The Filter button: fields on the left, the chosen one's options on the right.
reset()
table('fields').push(
  { id: 'f-team', project_id: 'pr-web', name: 'Team', kind: 'select', options: ['Core', 'Growth'], issue_type_ids: null, required: false, position: 0 },
  { id: 'f-size', project_id: 'pr-web', name: 'Size', kind: 'number', options: [], issue_type_ids: null, required: false, position: 1 })
table('issues').find((i) => i.id === 'i-web-3')!.custom = { 'f-team': 'Growth', 'f-size': 8 }
table('issues').find((i) => i.id === 'i-web-4')!.coassignee_ids = ['p-sara']
window.localStorage.removeItem('elevance.work.cycle-view')
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles')
await waitFor(() => text().includes('Hero banner'))
const filterBox = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Filter"]')
const filterFields = () => [...filterBox()!.querySelectorAll('[aria-label="Fields"] [role="button"]')].map((b) => b.getAttribute('aria-label')).join()
// An option's words, without an avatar's initials.
const choice = (o: Element) => o.querySelector('.MuiListItemText-root')?.textContent
const choices = () => [...filterBox()!.querySelectorAll('[role="option"]')].map(choice).join()
const tick = (label: string) => click([...filterBox()!.querySelectorAll('[role="option"]')].find((o) => choice(o) === label))
const rows = () => [...document.querySelectorAll('[data-group] [data-issue]')].map((r) => r.getAttribute('data-issue')).join()
const every = rows()
await click(button('Filter'))
check('Filter opens its fields, the first one’s options beside them', filterFields() === 'Parent,Owner,Assignee,Status,Type,Labels' &&
  choices() === 'No parent,WEB-1 Launch the new site,WEB-2 Hero banner', `${filterFields()} | ${choices()}`)
await tick('WEB-1 Launch the new site')
check('an epic keeps its issues and their sub-tasks', rows() === 'WEB-2' && !!filterBox()?.textContent?.includes('1 of 2 issues'), rows())
await click(button('Status', filterBox()!))
check('every status of the workflow is offered, in order', choices() === 'To Do,In Progress,In Review,Done', choices())
await tick('In Progress')
await tick('In Review')
check('fields narrow each other, a field’s values add up', rows() === 'WEB-2', rows())
check('the button counts the fields in use, each field its values', !!button('Filter: 2 fields in use') && !!button('Status: 2 chosen', filterBox()!))
await click(button('Clear Status', filterBox()!))
check('Clear empties the field in view', rows() === 'WEB-2' && !!button('Filter: 1 field in use'))
await click(button('Clear all', filterBox()!))
check('Clear all empties every one', rows() === every && !!button('Filter'), rows())
await click(button('Owner', filterBox()!))
check('owners: you first', choices() === 'No owner,Sara Iqbal (you),Amna Khan', choices())
await click(button('Assignee', filterBox()!))
await tick('Sara Iqbal (you)')
check('Assignee keeps what they are assigned to: a sub-task, opened in its issue', rows() === 'WEB-2' &&
  !!document.querySelector('[data-subtask="WEB-4"]'), rows())
await click(button('Clear all', filterBox()!))
await click(button('Labels', filterBox()!))
await tick('frontend')
check('a label keeps what has it', rows() === 'WEB-2', rows())
// A field of your own choosing, remembered here; what it's filtered to is only in the address.
await click(button('Clear all', filterBox()!))
await click(button('Add field', filterBox()!))
check('Add field offers the rest of an issue’s fields, and the project’s own', choices() ===
  'Priority,Reporter,Release,Effort,Due date,Start date,Age in status,Age,Created,Updated,Resolved,Team,Size', choices())
await tick('Team')
check('…one picked joins the fields, with its options', filterFields().endsWith(',Labels,Team') && choices() === 'No value,Core,Growth' &&
  window.localStorage.getItem('elevance.work.filter-fields') === '["cf.f-team"]', `${filterFields()} | ${choices()}`)
await tick('Growth')
check('…and filters by its value', rows() === 'WEB-3' && location.search.includes('cf.f-team=Growth'), rows())
await click(button('Add field', filterBox()!))
await tick('Size')
await type('At least', '5', filterBox()!)
check('a number is a range', await waitFor(() => !!button('Size: 1 chosen', filterBox()!)) && location.search.includes('cf.f-size=5..') && rows() === 'WEB-3', location.search)
await click(button('Clear Size', filterBox()!))
check('…cleared, its box too', await waitFor(() => !location.search.includes('f-size')) && field('At least', filterBox()!)?.querySelector('input')?.value === '')
await click(button('Remove Team', filterBox()!))
check('removing a field drops its filter as well', filterFields().endsWith(',Labels,Size') && rows() === every && !location.search.includes('f-team') &&
  window.localStorage.getItem('elevance.work.filter-fields') === '["cf.f-size"]', filterFields())
await click(button('Labels', filterBox()!))
await tick('frontend')
await click(button('Board'))
check('the filter holds on the board as well', await waitFor(() => !!column('In Progress')?.textContent?.includes('Hero banner')) &&
  !document.querySelector('[data-issue="WEB-3"]') && !!button('Filter: 1 field in use'))

// All of it in the address: a link opens the same board.
check('the filter and the view are in the address', location.search === '?view=board&labels=frontend', location.search)
await typeInto('Filter this board', 'hero')
check('…the search follows after a pause', await waitFor(() => location.search.includes('q=hero')), location.search)
window.localStorage.removeItem('elevance.work.cycle-view')
await mountApp('/projects/WEB/cycles?view=board&group=epic&people=p-sara&status=st-web-doing&q=hero')
check('a link opens with its view, grouping, filters and search', await waitFor(() => !!column('In Progress')?.textContent?.includes('Hero banner')) &&
  !document.querySelector('[data-issue="WEB-4"]') && text().includes('Launch the new site') && button('Only Sara Iqbal')?.getAttribute('aria-pressed') === 'true' &&
  !!button('Filter: 1 field in use') && labelled('Filter this board')?.value === 'hero')
check('…without changing what this browser remembers', window.localStorage.getItem('elevance.work.cycle-view') === null)
await mountApp('/projects/WEB/cycles?view=list&parent=i-web-1&people=p-omar')
await waitFor(() => text().includes('Nothing matches these filters.'))
check('someone a link filters to has an avatar to press, though nothing here is theirs', button('Only Omar Farooq')?.getAttribute('aria-pressed') === 'true')
await click(button('Only Omar Farooq'))
await waitFor(() => !!field('Cycle'))
await pickCycle('Cycle 2')
check('another cycle keeps the filters', await waitFor(() => location.search.includes('cycle=2')) && location.search.includes('parent=i-web-1') &&
  !location.search.includes('people'), location.search)
await click(button('Filter: 1 field in use'))
check('…the parent still named, though nothing here is under it', await waitFor(() => choices() === 'WEB-1 Launch the new site'), choices())

// Assigned to someone else's issue: found by both people, in its owner's lane alone.
reset()
Object.assign(table('issues').find((i) => i.id === 'i-web-5')!, { place: 'cycle', cycle_id: 'cy-1', assignee_id: 'p-amna', coassignee_ids: ['p-sara'] })
window.localStorage.removeItem('elevance.work.cycle-view')
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles')
await waitFor(() => text().includes('Fix the footer links'))
await click(button('Only Sara Iqbal'))
check('a person’s avatar keeps what they own and what they’re assigned to', await waitFor(() => !text().includes('Fix the footer links')) &&
  text().includes('Hero banner') && text().includes('Pricing page'))
await choose('Group by', 'Owner')
check('…grouped by owner alone', groups() === 'Amna Khan,Sara Iqbal' && !!group('Amna Khan')?.textContent?.includes('Pricing page') &&
  !group('Sara Iqbal')?.textContent?.includes('Pricing page'), groups())
check('…a row naming both', !!group('Amna Khan')?.querySelector('[aria-label="Owner: Amna Khan. Assignees: Sara Iqbal"]'))
field('Group by')?.querySelector('[role="combobox"]')?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
await waitFor(() => options().length > 0)
check('…which has no grouping by assignees', options().map((o) => o.textContent).join() === 'Status,Owner,Epic', options().map((o) => o.textContent).join())
await click(options()[0])

reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles')
await waitFor(() => !!field('Cycle'))

await pickCycle('Cycle 2')
check('the upcoming cycle is a click away, empty until planned', await waitFor(() => !!document.querySelector('[data-cycle="Cycle 2"]')) &&
  location.search === '?cycle=2' && text().includes('Nothing planned yet.') && !text().includes('Hero banner'), location.search)
check('a member names no cycle', !button('Edit Cycle 2'))

reset()
table('cycles').find((c) => c.id === 'cy-1')!.state = 'past'
table('cycles').push({ id: 'cy-3', project_id: 'pr-web', number: 3, name: 'Cycle 3', goal: '', state: 'current', start_date: '2026-10-21',
  end_date: '2026-11-03', started_at: '2026-10-21T00:00:00Z', completed_at: null, created_at: '2026-10-21T00:00:00Z' })
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/cycles?cycle=1')
check('a past cycle opens by its number', await waitFor(() => !!document.querySelector('[data-cycle="Cycle 1"]')) &&
  text().includes('Ended') && text().includes('Past') && !button('Edit Cycle 1'))
field('Cycle')?.querySelector('[role="combobox"]')?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
await waitFor(() => options().length > 0)
check('…and the select lists the cycles: upcoming, current, then past, latest first',
  options().map((o) => o.querySelector('p')?.textContent).join() === 'Cycle 2,Cycle 3,Cycle 1',
  options().map((o) => o.textContent).join())
document.querySelector('[role="listbox"]')?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
await waitFor(() => !options().length)

reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/cycles')
await waitFor(() => text().includes('Hero banner'))
await click(button('Edit Cycle 1'))
await type('Name', 'Launch week', dialog()!)
await click(button('Save', dialog()!))
check('an admin or manager names a cycle', JSON.stringify(lastUpdate('cycles')?.values) === '{"name":"Launch week","goal":"Ship the hero"}',
  JSON.stringify(lastUpdate('cycles')))
await click(button('Move WEB-2'))
check('…and a card\'s menu sends it elsewhere', menuItems().includes('Worklog') && menuItems().includes('Board') &&
  menuItems().includes('Cycle 2 (upcoming)') && !menuItems().includes('Cycle 1 (current)'), menuItems())
await click(menuItem('Worklog'))
// It had been started, so it asks (waiting.test.tsx).
await click(button('Move to Worklog', dialog()!))
check('…back to the worklog, leaving the cycle', JSON.stringify(lastUpdate('issues')?.values) === '{"place":"worklog","cycle_id":null}' &&
  await waitFor(() => !text().includes('Hero banner')), JSON.stringify(lastUpdate('issues')))

// A restricted workflow: only its moves are offered.
reset()
table('projects').find((p) => p.id === 'pr-web')!.restricted_workflow = true
table('status_transitions').push({ project_id: 'pr-web', from_status_id: 'st-web-doing', to_status_id: 'st-web-review' })
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles')
await waitFor(() => text().includes('Hero banner'))
await click(button('Move WEB-2'))
const item = (label: string) => [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent === label)
check('a restricted workflow offers only its moves', item('In Review')?.getAttribute('aria-disabled') !== 'true' &&
  item('Done')?.getAttribute('aria-disabled') === 'true' && item('To Do')?.getAttribute('aria-disabled') === 'true')
await closeMenu()
await mountApp('/projects/WEB/cycles?issue=WEB-2')
await settleLazy()
await waitFor(() => !!dialog()?.textContent?.includes('Hero banner'))
const statusCombo = [...dialog()!.querySelectorAll('.MuiFormLabel-root')].find((l) => l.textContent?.trim() === 'Status')?.closest('.MuiFormControl-root')
statusCombo?.querySelector('[role="combobox"]')?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
check('…the issue view too: where it is, and where it may go', await waitFor(() =>
  [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent).join() === 'In Progress,In Review'),
  [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent).join())

// ---------------- sub-tasks within their issue ----------------
reset()
const subtask = (id: string, number: number, title: string, extra: object) => table('issues').push({ ...table('issues').find((i) => i.id === 'i-web-4')!,
  id, number, key: `WEB-${number}`, title, rank: number * 1024, ...extra })
// One finished in an earlier cycle; an open one here whose issue was finished
// in an earlier cycle; and a finished one whose issue isn't here either.
subtask('i-web-20', 20, 'Pick the photo', { cycle_id: 'cy-0', status_id: 'st-web-done', resolved_at: '2026-10-05T10:00:00Z' })
subtask('i-web-21', 21, 'Price table', { parent_id: 'i-web-5' })
Object.assign(table('issues').find((i) => i.id === 'i-web-5')!, { place: 'cycle', cycle_id: 'cy-0', status_id: 'st-web-done', resolved_at: '2026-10-05T10:00:00Z' })
subtask('i-web-22', 22, 'Form copy', { parent_id: 'i-web-6', status_id: 'st-web-done', resolved_at: '2026-10-16T10:00:00Z' })
window.localStorage.removeItem('elevance.work.cycle-view')
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles')
const nested = () => [...document.querySelectorAll('[data-subtask]')].map((r) => r.getAttribute('data-subtask')).join()
const count = () => document.querySelector('[data-subtask-count]')?.textContent
const expander = () => document.querySelector<HTMLElement>('button[aria-label^="Sub-tasks of WEB-2"]')
check('a row says how many of its sub-tasks are done, those finished elsewhere too', await waitFor(() => count() === '1/2') &&
  expander()?.getAttribute('aria-label') === 'Sub-tasks of WEB-2: 1 of 2 done' && nested() === '', count())
check('…never listed itself: an open one whose issue isn’t here brings it', await waitFor(() => rows() === 'WEB-2,WEB-3,WEB-5'), rows())
check('…which the cycle’s progress leaves out', text().includes('1 of 2 done'))
await click(button('Show sub-tasks'))
check('the toggle opens them all', await waitFor(() => nested() === 'WEB-4,WEB-20,WEB-21') && rows() === 'WEB-2,WEB-3,WEB-5', `${rows()} | ${nested()}`)
await click(expander())
check('…one can still be folded', nested() === 'WEB-21', nested())
await click(button('Show sub-tasks'))
check('…and it folds them all', await waitFor(() => nested() === ''), nested())
await click(expander())
check('…opened, they’re under it', nested() === 'WEB-4,WEB-20' && expander()?.getAttribute('aria-expanded') === 'true' && !location.search.includes('issue='), nested())
await click(expander())
check('…and fold away', nested() === '')

// By hand or not: a fresh page, where nothing was opened or folded.
await mountApp('/projects/WEB/cycles?people=p-amna')
check('a filter a sub-task passes keeps its issue, opened', await waitFor(() => nested() === 'WEB-4,WEB-20,WEB-21') && rows() === 'WEB-2,WEB-5', `${rows()} | ${nested()}`)
await click(button('Only Amna Khan'))
check('…folded again without it', await waitFor(() => nested() === '' && rows() === 'WEB-2,WEB-3,WEB-5'), `${rows()} | ${nested()}`)
await click(button('Board'))
await waitFor(() => !!column('In Progress'))
check('a card has them at its foot', !!column('In Progress')?.querySelector('[data-issue="WEB-2"]')?.contains(expander()) && count() === '1/2')
await click(expander())
await click(button('Status of WEB-4: To Do'))
await click(menuItem('Done'))
check('a sub-task’s status is changed there', lastUpdate('issues')?.values.status_id === 'st-web-done' &&
  JSON.stringify(lastUpdate('issues')?.filters) === '[["id","eq","i-web-4"]]' &&
  await waitFor(() => count() === '2/2') && !location.search.includes('issue='), JSON.stringify(lastUpdate('issues')))
failNext('issues.update', { code: '42501', message: 'new row violates row-level security policy for table "issues"' })
await click(button('Status of WEB-20: Done'))
await click(menuItem('To Do'))
check('…a refused change goes back, and says why', await waitFor(() => text().includes("You don't have permission to do that.")) && count() === '2/2')
await click(document.querySelector('[data-subtask="WEB-4"]'))
check('a click on one opens it, not its parent', await waitFor(() => location.search.includes('issue=WEB-4')), location.search)
await settleLazy()

reset()
signInAs(PEOPLE.viewer)
await mountApp('/projects/WEB/cycles?view=board')
await waitFor(() => !!expander())
await click(expander())
check('a viewer sees them, with no status to change', nested() === 'WEB-4' && !document.querySelector('button[aria-label^="Status of"]'))

// ---------------- the Board ----------------
reset()
table('issues').push({ ...table('issues').find((i) => i.key === 'OPS-2')!, id: 'i-ops-3', number: 3, key: 'OPS-3', title: 'Old and done',
  status_id: 'st-ops-done', resolved_at: '2026-09-01T10:00:00Z' })
// Doing shares the To Do column, renamed Open.
table('board_columns').find((c) => c.id === 'col-ops-todo')!.name = 'Open'
table('project_statuses').find((s) => s.id === 'st-ops-doing')!.column_id = 'col-ops-todo'
table('board_columns').splice(table('board_columns').findIndex((c) => c.id === 'col-ops-doing'), 1)
signInAs(PEOPLE.member)
await mountApp('/projects/OPS/board')
check('the Board shows what was pushed to it, in its own columns', await waitFor(() => text().includes('Laptop for Hina')) &&
  columns() === 'Open,Done', columns())
const cardAge = () => document.querySelector('[data-issue="OPS-1"] [data-age]')
check('a card says how many days it has been in its status', cardAge()?.textContent === '6d', cardAge()?.textContent ?? 'none')
check('…a column holding two statuses shows both', !!column('Open')?.textContent?.includes('Laptop for Hina') &&
  !!column('Open')?.textContent?.includes('Renew the domain'))
check('…asking only for the board\'s unresolved or recently resolved work',
  captured.selects.some((s) => s.table === 'issues' && JSON.stringify(s.filters).includes('["place","eq","board"]') &&
    JSON.stringify(s.filters).includes('[["resolved_at","is",null],["resolved_at","gte","2026-10-07"]]')),
  JSON.stringify(captured.selects.filter((s) => s.table === 'issues').map((s) => s.filters)))
check('…so work done weeks ago has dropped off', !text().includes('Old and done'))
await click(button('Move OPS-1'))
check('a card\'s menu names each status in a shared column', menuItems().includes('Open: Doing') && menuItems().includes('Done'), menuItems())
await click(menuItem('Open: Doing'))
check('…and moves it to that status', lastUpdate('issues')?.values.status_id === 'st-ops-doing', JSON.stringify(lastUpdate('issues')))
check('…where its days start again', await waitFor(() => !cardAge()) && !('status_since' in lastUpdate('issues')!.values))
await click(button('Create issue'))
check('“Create issue” in the first column opens the create dialog there', await waitFor(() => dialog()?.textContent?.includes('Create issue')))
check('…which tells a member it goes to Triage', await waitFor(() => !!field('Goes to', dialog()!)?.textContent?.includes('Triage')), field('Goes to', dialog()!)?.textContent ?? 'no field')

reset()
table('project_statuses').find((s) => s.id === 'st-ops-doing')!.column_id = null
signInAs(PEOPLE.admin)
await mountApp('/projects/OPS/board')
check('issues in a status off the board are counted, not lost', await waitFor(() => text().includes('Laptop for Hina')) &&
  text().includes('1 issue is in a status that isn’t on the board (Doing)') && !text().includes('Renew the domain'))

// ---------------- the worklog, as a member ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/worklog')
check('the worklog lists Triage, then the Worklog', await waitFor(() => !!list('Triage') && !!list('Worklog')))
check('…accepted work in the Worklog', !!list('Worklog')?.textContent?.includes('Pricing page') &&
  !!list('Worklog')?.textContent?.includes('Contact form'))
check('…but not epics, sub-tasks, or what\'s planned', !list('Worklog')?.textContent?.includes('Launch the new site') &&
  !text().includes('Headline copy') && !list('Worklog')?.textContent?.includes('Hero banner'))
check('…and Triage says what it is for', !!list('Triage')?.textContent?.includes('What members propose lands here'))
await click(button('Move WEB-5'))
check('a member\'s row menu doesn\'t move it', !menuItems().includes('Board') && !menuItems().includes('Triage') && menuItems().includes('Add to epic…'),
  menuItems())
await closeMenu()
await click(button('Propose an issue', list('Triage')!))
await typeInto('New issue summary', 'Dark mode', list('Triage')!)
await submit(labelled('New issue summary', list('Triage')!))
const proposed = captured.inserts.filter((i) => i.table === 'issues').at(-1)?.rows[0]
check('a member proposes an issue to Triage', proposed?.title === 'Dark mode' && proposed.place === 'triage' && proposed.type_id === 't-story',
  JSON.stringify(proposed))
check('…and it\'s listed there', !!list('Triage')?.textContent?.includes('Dark mode'))
await click(button('Create issue', list('Worklog')!))
await typeInto('New issue summary', 'Light mode', list('Worklog')!)
await submit(labelled('New issue summary', list('Worklog')!))
const added = captured.inserts.filter((i) => i.table === 'issues').at(-1)?.rows[0]
check('…or adds one straight to the Worklog', added?.title === 'Light mode' && added.place === 'worklog' &&
  await waitFor(() => !!list('Worklog')?.textContent?.includes('Light mode')), JSON.stringify(added))

// ---------------- a project with more issues than one request returns ----------------
reset()
const old = table('issues').find((i) => i.key === 'WEB-3')!
const waiting = table('issues').find((i) => i.key === 'WEB-6')!
for (let n = 0; n < 1200; n++) table('issues').push({ ...old, id: `a-${n}`, number: 100 + n, key: `WEB-${100 + n}`, title: `Long done ${n}`, rank: n / 1200 })
table('issues').push({ ...waiting, id: 'z-1', number: 2001, key: 'WEB-2001', title: 'Past the limit', rank: 900000 },
  { ...waiting, id: 'z-2', number: 2002, key: 'WEB-2002', title: 'Next cycle, past the limit', rank: 900001, place: 'cycle', cycle_id: 'cy-2', assignee_id: PEOPLE.member.id })
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/worklog')
check('however many issues a project has, the Worklog lists all that wait', await waitFor(() => !!list('Worklog')?.textContent?.includes('Past the limit')) &&
  !!list('Worklog')?.textContent?.includes('Pricing page'))
check('…and the upcoming cycle all it holds', !!list('Cycle 2')?.textContent?.includes('Next cycle, past the limit'), [...document.querySelectorAll('[data-list]')].map((l) => l.getAttribute('data-list')).join())

// ---------------- the worklog, as an admin or manager ----------------
reset()
const base = table('issues').find((i) => i.key === 'WEB-6')!
table('issues').push({ ...base, id: 'i-web-7', number: 7, key: 'WEB-7', title: 'Dark mode', place: 'triage', rank: 9000 },
  { ...base, id: 'i-web-8', number: 8, key: 'WEB-8', title: 'Spam idea', place: 'triage', rank: 9100 })
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/worklog')
await waitFor(() => !!list('Triage')?.textContent?.includes('Dark mode'))
await click(button('Move WEB-7'))
check('a triage row can go to the worklog, the board or a cycle, or be declined',
  ['Worklog', 'Board', 'Cycle 1 (current)', 'Cycle 2 (upcoming)', 'Decline…'].every((x) => menuItems().includes(x)), menuItems())
await click(menuItem('Worklog'))
check('accepting puts it in the worklog, at the top', lastUpdate('issues')?.values.place === 'worklog' &&
  (lastUpdate('issues')?.values.rank as number) < 5 * 1024 && !!list('Worklog')?.textContent?.includes('Dark mode'), JSON.stringify(lastUpdate('issues')))

await click(button('Move WEB-8'))
await click(menuItem('Decline…'))
check('declining asks first', await waitFor(() => !!dialog()?.textContent?.includes('Decline WEB-8?')))
await click(button('Decline', dialog()!))
check('…then deletes it', captured.deletes.some((d) => d.table === 'issues' && JSON.stringify(d.filters).includes('i-web-8')) &&
  await waitFor(() => !text().includes('Spam idea')), JSON.stringify(captured.deletes))

await click(button('Move WEB-5'))
check('a worklog row isn\'t declined', !menuItems().includes('Decline…'))
await click(menuItem('Cycle 2 (upcoming)'))
check('a row\'s menu plans it into a cycle', JSON.stringify(lastUpdate('issues')?.values) === '{"place":"cycle","cycle_id":"cy-2"}',
  JSON.stringify(lastUpdate('issues')))
check('…and it leaves the worklog', await waitFor(() => !list('Worklog')?.textContent?.includes('Pricing page')))

await click(button('Create issue', list('Worklog')!))
await typeInto('New issue summary', 'Newsletter signup', list('Worklog')!)
await submit(labelled('New issue summary', list('Worklog')!))
const quick = captured.inserts.filter((i) => i.table === 'issues').at(-1)?.rows[0]
check('an admin creates right in the worklog', quick?.title === 'Newsletter signup' && quick.place === 'worklog', JSON.stringify(quick))
check('…and it\'s listed there', !!list('Worklog')?.textContent?.includes('Newsletter signup'))

// ---------------- the worklog's quick filters and epics ----------------
reset()
table('issues').find((i) => i.key === 'WEB-6')!.parent_id = 'i-web-1'
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/worklog')
const lists = () => [...document.querySelectorAll('[data-list]')].map((l) => l.textContent).join(' ')
const panel = () => document.querySelector('aside[aria-label="Epics"]')
const menuItemWith = (words: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => m.textContent?.includes(words))

check('a row shows its epic', await waitFor(() => !!list('Worklog')?.querySelector('[data-issue="WEB-6"]')?.textContent?.includes('Launch the new site')))
check('no “Only my issues” or “Recently updated”, and no pointer to the board', !button('Only my issues') && !button('Recently updated') &&
  !text().includes('work is on the'))
await click(button('Filter'))
check('the worklog has the board’s Filter button, not another project’s or a deleted field', filterFields() === 'Parent,Owner,Assignee,Status,Type,Labels' &&
  choices() === 'No parent,WEB-1 Launch the new site', `${filterFields()} | ${choices()}`)
await click(button('Type', filterBox()!))
await tick('Story')
check('…narrowing every list, in the address too', lists().includes('Pricing page') && lists().includes('Hero banner') && !lists().includes('Contact form') &&
  location.search === '?type=t-story' && !!button('Filter: 1 field in use'), location.search)
await click(button('Status', filterBox()!))
check('…what waits has no status; a cycle’s has, never a done one', choices() === 'No status,To Do,In Progress,In Review', choices())
await tick('No status')
check('…so No status keeps what waits', lists().includes('Pricing page') && !lists().includes('Hero banner'))
document.querySelector('.MuiBackdrop-root')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await waitFor(() => !filterBox())
await click(button('Clear filters'))
await mountApp('/projects/WEB/worklog?due=2026-10-20..2026-10-20')
await waitFor(() => !!list('Worklog'))
check('a link by a field not added here filters by it', lists().includes('Pricing page') && !lists().includes('Contact form') && !!button('Filter: 1 field in use'))
await click(button('Filter: 1 field in use'))
check('…and shows it among the fields, to change or remove', filterFields().endsWith(',Labels,Due date: 1 chosen'), filterFields())
await click(button('Remove Due date', filterBox()!))
document.querySelector('.MuiBackdrop-root')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await waitFor(() => !filterBox())
check('“Clear filters” shows everything again', lists().includes('Pricing page') && lists().includes('Contact form') && lists().includes('Hero banner') &&
  location.search === '')
await click(button('Only Sara Iqbal'))
check('an assignee’s avatar keeps their issues', lists().includes('Pricing page') && !lists().includes('Contact form'))
await typeInto('Search the worklog', 'pric')
await click(button('Clear filters'))
check('Clear filters empties the search and the address', await waitFor(() => location.search === '') && labelled('Search the worklog')?.value === '', location.search)

check('the Epics panel starts closed', !panel())
await click(button('Epics'))
check('“Epics” opens the panel with each epic and its progress', !!panel()?.textContent?.includes('Launch the new site') &&
  !!panel()?.textContent?.includes('0 of 2 done'), panel()?.textContent ?? '')
check('…remembered in this browser', window.localStorage.getItem('elevance.work.backlog-epics') === '1')
await click(button('Epic Launch the new site'))
check('an epic in the panel filters the lists to its issues', lists().includes('Contact form') && !lists().includes('Pricing page'))
check('…and says so beside the filters, as the Filter button’s Parent', text().includes('Epic: Launch the new site') &&
  location.search === '?parent=i-web-1' && !!button('Filter: 1 field in use'), location.search)
await click(button('Issues without epic'))
check('“Issues without epic” keeps the rest', !lists().includes('Contact form') && lists().includes('Pricing page'))
await click(button('All issues'))
check('“All issues” lifts the epic filter', lists().includes('Contact form') && lists().includes('Pricing page'))

await click(button('Move WEB-5'))
await click(menuItem('Add to epic…'))
await click(menuItemWith('Launch the new site'))
check('a row’s menu puts it under an epic', lastUpdate('issues')?.values.parent_id === 'i-web-1' &&
  JSON.stringify(lastUpdate('issues')?.filters) === '[["id","eq","i-web-5"]]', JSON.stringify(lastUpdate('issues')))
check('…and the row shows it', !!list('Worklog')?.querySelector('[data-issue="WEB-5"]')?.textContent?.includes('Launch the new site'))
check('…and the panel counts it', !!panel()?.textContent?.includes('0 of 3 done'), panel()?.textContent ?? '')

const openEpic = panel()?.querySelector<HTMLAnchorElement>('a[aria-label="Open WEB-1"]')
check('each epic in the panel has an icon that opens it', !!openEpic && openEpic.getAttribute('href')?.includes('issue=WEB-1') === true,
  openEpic?.getAttribute('href') ?? 'none')
check('…beside its filter button, not inside it', !openEpic?.closest('button'))
await click(button('Epic Launch the new site: change', list('Worklog')?.querySelector('[data-issue="WEB-5"]') ?? undefined))
const openFromMenu = menuItem('Open WEB-1')
check('a row’s epic menu opens the epic too', openFromMenu?.getAttribute('href')?.includes('issue=WEB-1') === true,
  openFromMenu?.getAttribute('href') ?? 'none')
await click(menuItem('Remove from epic'))
check('the epic chip takes it out again', lastUpdate('issues')?.values.parent_id === null, JSON.stringify(lastUpdate('issues')))
check('…and the chip goes', !list('Worklog')?.querySelector('[data-issue="WEB-5"]')?.textContent?.includes('Launch the new site'))

failNext('issues.update', { code: '23514', message: 'Only an epic can be the parent of this issue.' })
await click(button('Move WEB-5'))
await click(menuItem('Add to epic…'))
await click(menuItemWith('Launch the new site'))
check('a refused epic goes back, and says why', text().includes('Only an epic can be the parent of this issue.') &&
  !list('Worklog')?.querySelector('[data-issue="WEB-5"]')?.textContent?.includes('Launch the new site'))

await click(button('Create epic'))
await typeInto('New epic name', 'Checkout')
await submit(labelled('New epic name'))
const newEpic = captured.inserts.filter((i) => i.table === 'issues').at(-1)?.rows[0]
check('“Create epic” adds an epic to the project', newEpic?.title === 'Checkout' && newEpic.type_id === 't-epic' &&
  newEpic.project_id === 'pr-web' && !newEpic.cycle_id, JSON.stringify(newEpic))
check('…listed in the panel, and (a member\'s) in Triage to be accepted', !!panel()?.textContent?.includes('Checkout') &&
  !!list('Triage')?.textContent?.includes('Checkout') && !list('Worklog')?.textContent?.includes('Checkout'))

await click(button('Close the epics panel'))
check('the panel closes', !panel() && window.localStorage.getItem('elevance.work.backlog-epics') === '0')

const press = async (key: string, target: Element = document.body, extra: KeyboardEventInit = {}) => {
  target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }))
  await waitFor(() => true)
}
await press('e')
check('E opens the epics panel', await waitFor(() => !!panel()))
await press('e')
check('…and E again closes it', await waitFor(() => !panel()))
await press('e', labelled('Search the worklog')!)
await press('e', document.body, { metaKey: true })
check('…but not while typing, nor with Cmd', !panel())

// ---------------- selecting issues and moving them together ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/worklog')
await waitFor(() => !!list('Worklog'))
const listNames = () => [...document.querySelectorAll('[data-list]')].map((l) => l.getAttribute('data-list')).join()
check('with Cycles on, the current and upcoming cycles sit between Triage and the Worklog', listNames() === 'Triage,Cycle 1,Cycle 2,Worklog', listNames())
check('…each with its open issues; what\'s done is only counted', !!list('Cycle 1')?.textContent?.includes('Hero banner') &&
  !list('Cycle 1')?.textContent?.includes('Fix the footer links') && !!list('Cycle 1')?.textContent?.includes('1 open issue, 1 done'), list('Cycle 1')?.textContent ?? '')
check('…a cycle that\'s on isn\'t marked off', !text().includes('(off)'))
check('…and a member plans nothing there', !button('Create issue', list('Cycle 1')!) && !labelled('Select WEB-2'))
await click(button('Move WEB-2', list('Cycle 1')!))
check('a member can\'t send an issue back to the worklog', !menuItem('Worklog') && !menuItem('Triage'), menuItems())
document.querySelector('[role="menu"]')?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
await waitFor(() => !document.querySelector('[role="menu"]'))
check('a member selects nothing (only admins and managers move issues)', !document.querySelector('[aria-label^="Select WEB-"]'))

reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/worklog')
await waitFor(() => !!list('Worklog')?.textContent?.includes('Pricing page'))
const row = (key: string) => document.querySelector<HTMLElement>(`[data-list] [data-issue="${key}"]`)
const clickRow = async (key: string, extra: MouseEventInit = {}) => {
  row(key)!.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, ...extra }))
  await waitFor(() => true)
}
const bar = () => document.querySelector('[role="toolbar"][aria-label="Selected issues"]')
const updatesSince = (n: number) => captured.updates.filter((u) => u.table === 'issues').slice(n)

check('nothing is selected at first', !bar())
await clickRow('WEB-5')
check('a click on a row opens it, selecting nothing', await waitFor(() => location.search.includes('issue=WEB-5') && !!dialog()) && !bar(), location.search)
await settleLazy()
await click(button('Close', dialog()!))
await waitFor(() => !dialog())
await clickRow('WEB-5', { ctrlKey: true })
check('Cmd/Ctrl-click selects a row', row('WEB-5')?.getAttribute('aria-selected') === 'true' && !!bar()?.textContent?.includes('1 issue selected'))
await clickRow('WEB-6', { ctrlKey: true })
check('Cmd/Ctrl-click adds another', !!bar()?.textContent?.includes('2 issues selected') && !!bar()?.textContent?.includes('4 effort'),
  bar()?.textContent ?? '')
await clickRow('WEB-6', { ctrlKey: true })
await clickRow('WEB-5', { ctrlKey: true })
check('…and again lets it go', !bar())

await click(labelled('Select WEB-5'))
await click(labelled('Select WEB-6'))
check('each row’s checkbox adds it', !!bar()?.textContent?.includes('2 issues selected'))
check('…and the bar only declines what is in Triage', !button('Decline', bar()!))
let n0 = captured.updates.filter((u) => u.table === 'issues').length
await click(button('Move to', bar()!))
await click(menuItem('Triage'))
const moved = updatesSince(n0)
check('the bar moves them all together', moved.length === 2 && moved.every((u) => u.values.place === 'triage') &&
  JSON.stringify(moved.map((u) => u.filters[0][2])) === '["i-web-5","i-web-6"]', JSON.stringify(moved))
check('…keeping their order', (moved[0].values.rank as number) < (moved[1].values.rank as number))
check('…and they show there, still selected', !!list('Triage')?.textContent?.includes('Pricing page') &&
  !!list('Triage')?.textContent?.includes('Contact form') && !!bar()?.textContent?.includes('2 issues selected'))
check('…which, all in Triage, can be declined together', !!button('Decline', bar()!))

n0 = captured.updates.filter((u) => u.table === 'issues').length
await click(button('Move WEB-6'))
check('a selected row’s menu speaks for the selection', !!menuItem('Worklog') &&
  [...document.querySelectorAll('[role="menu"] li')].some((li) => li.textContent === 'Move 2 issues to'))
await click(menuItem('Worklog'))
check('…and moves them all', updatesSince(n0).length === 2 && updatesSince(n0).every((u) => u.values.place === 'worklog') &&
  !!list('Worklog')?.textContent?.includes('Pricing page') && !!list('Worklog')?.textContent?.includes('Contact form'))

n0 = captured.updates.filter((u) => u.table === 'issues').length
await click(button('Epic', bar()!))
await click(menuItemWith('Launch the new site'))
check('the bar puts them all under an epic', updatesSince(n0).length === 2 && updatesSince(n0).every((u) => u.values.parent_id === 'i-web-1'))

n0 = captured.updates.filter((u) => u.table === 'issues').length
await click(button('Move to', bar()!))
await click(menuItem('Cycle 2 (upcoming)'))
check('planning what has no owner asks who it is, before moving anything', await waitFor(() => !!asking()) && updatesSince(n0).length === 0 &&
  !!asking()?.textContent?.includes('Who owns WEB-6?') && !!asking()?.textContent?.includes('1 of the 2 has none'), asking()?.textContent ?? '')
await submit(asking()!.querySelector('input'))
check('…and won’t go without one', !!asking()?.textContent?.includes('Choose an owner.') && updatesSince(n0).length === 0)
await pickOwner(asking()!, 'Amna Khan')
await click(button('Move', asking()!))
await waitFor(() => !asking() && updatesSince(n0).length === 2)
check('…the new owner only for what had none', updatesSince(n0).map((u) => u.values.assignee_id ?? '-').sort().join() === '-,p-amna', JSON.stringify(updatesSince(n0)))
check('…or plans them into a cycle, where they show, still selected', updatesSince(n0).length === 2 &&
  updatesSince(n0).every((u) => u.values.place === 'cycle' && u.values.cycle_id === 'cy-2') && !!list('Cycle 2')?.textContent?.includes('Pricing page') &&
  !list('Worklog')?.textContent?.includes('Pricing page') && !!bar()?.textContent?.includes('2 issues selected'), JSON.stringify(updatesSince(n0)))
await click(button('Create issue', list('Cycle 2')!))
await typeInto('New issue summary', 'Straight into the cycle', list('Cycle 2')!)
const insertsBefore = captured.inserts.length
await submit(labelled('New issue summary', list('Cycle 2')!))
check('a cycle’s new issue needs an owner', captured.inserts.length === insertsBefore)
await pickOwner(list('Cycle 2')!, 'Sara Iqbal')
await submit(labelled('New issue summary', list('Cycle 2')!))
const inCycle = captured.inserts.filter((i) => i.table === 'issues').at(-1)?.rows[0]
check('an admin creates right in a cycle', inCycle?.place === 'cycle' && inCycle.cycle_id === 'cy-2' && inCycle.assignee_id === 'p-sara' && !!list('Cycle 2')?.textContent?.includes('Straight into the cycle'), JSON.stringify(inCycle))

n0 = captured.updates.filter((u) => u.table === 'issues').length
await click(button('Move to', bar()!))
await click(menuItem('Board'))
check('…and pushes them on to the board', updatesSince(n0).length === 2 &&
  updatesSince(n0).every((u) => JSON.stringify(u.values) === '{"place":"board","cycle_id":null}') &&
  await waitFor(() => !list('Worklog')?.textContent?.includes('Pricing page')) && !bar(), JSON.stringify(updatesSince(n0)))

reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/worklog')
await waitFor(() => !!row('WEB-5'))
await clickRow('WEB-5', { ctrlKey: true })
await clickRow('WEB-6', { shiftKey: true })
check('Shift-click selects the range', !!bar()?.textContent?.includes('2 issues selected'))
document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
check('Esc clears the selection', await waitFor(() => !bar()))
await click(labelled('Select WEB-5'))
await click(button('Clear the selection'))
check('…as does the bar’s close button', !bar())

// ---------------- from a cycle on, without an owner ----------------
// There since before every planned issue had one.
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/cycles')
await waitFor(() => !!button('Move WEB-3'))
n0 = captured.updates.filter((u) => u.table === 'issues').length
await click(button('Move WEB-3'))
await click(menuItem('Board'))
check('sending on what has no owner asks for one too', await waitFor(() => !!asking()?.textContent?.includes('Who owns WEB-3?')) && updatesSince(n0).length === 0)
await pickOwner(asking()!, 'Sara Iqbal')
await click(button('Move', asking()!))
check('…and goes with it', await waitFor(() => updatesSince(n0).length === 1) &&
  JSON.stringify(updatesSince(n0)[0].values) === '{"place":"board","cycle_id":null,"assignee_id":"p-sara"}', JSON.stringify(updatesSince(n0)))

// ---------------- what a viewer can't do ----------------
reset()
signInAs(PEOPLE.viewer)
table('issues').find((i) => i.key === 'WEB-6')!.parent_id = 'i-web-1'
await mountApp('/projects/WEB/worklog')
check('a viewer sees the worklog', await waitFor(() => !!list('Worklog')))
check('…with no planning controls', !button('Create issue') && !button('Propose an issue') &&
  !document.querySelector('[aria-label^="Move WEB-"]'))
await click(button('Epics'))
check('…and selects nothing', !document.querySelector('[aria-label^="Select WEB-"]') && !row('WEB-5')?.hasAttribute('aria-selected'))
check('…a row’s epic chip opens the epic', list('Worklog')?.querySelector('[data-issue="WEB-6"] a[href*="issue=WEB-1"]')?.textContent === 'Launch the new site')
check('…epics shown but not changed', !!list('Worklog')?.textContent?.includes('Launch the new site') &&
  !document.querySelector('[aria-label$=": change"]') && !button('Create epic') && !!document.querySelector('aside[aria-label="Epics"]'))

done()
