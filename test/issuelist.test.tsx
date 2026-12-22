// The Issues page beyond its basic filters (test/search): any field, cycles
// by name or as they are today, custom fields; grouping and columns; and
// saved filters: what they keep, who sees them, changing one.
import { setupDom, reporter, text, button, click, dialog, type, choose, menuItem, freezeToday, settle, waitFor, options, labelled, setScreen, field } from './setup'
setupDom()

const { mountApp, location } = await import('./app')
const { reset, signInAs, captured, table, failNext, PEOPLE, TODAY } = await import('./mockSupabase')

const { check, done } = reporter()
freezeToday(TODAY)

const chip = (label: string) => [...document.querySelectorAll('.MuiChip-root')].find((c) => c.textContent?.split(':')[0] === label)
const option = (label: string) => options().find((o) => o.textContent?.trim() === label)
const closePopover = () => click(document.querySelector('.MuiPopover-root .MuiBackdrop-root'))
const listed = () => [...document.querySelectorAll('[data-issue]')].map((r) => r.getAttribute('data-issue')).sort().join()
const groups = () => [...document.querySelectorAll('[data-group]')].map((g) => g.textContent).join(' | ')
const headers = () => [...document.querySelectorAll('thead th')].map((h) => h.textContent).filter(Boolean).join()
const query = () => new URLSearchParams(location.search)
async function more(name: string) {
  await click(button('More'))
  await click(option(name))
}
async function pickSelect(label: string, name: string) {
  labelled(label)?.closest('.MuiInputBase-root')?.querySelector('[role="combobox"]')?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await settle()
  await click(option(name))
}

// WEB's Severity and Browsers, on two issues.
function customFields() {
  const f = (id: string, name: string, kind: string, opts: string[], position: number) =>
    table('fields').push({ id, project_id: 'pr-web', name, kind, options: opts, issue_type_ids: null, required: false, position })
  f('f-sev', 'Severity', 'select', ['Low', 'High, really'], 0)
  f('f-eff', 'Effort', 'number', [], 1)
  Object.assign(table('issues').find((i) => i.id === 'i-web-5')!, { custom: { 'f-sev': 'High, really', 'f-eff': 8 } })
  Object.assign(table('issues').find((i) => i.id === 'i-web-6')!, { custom: { 'f-sev': 'Low', 'f-eff': 3 } })
}

// ---------------- any field ----------------
reset()
table('issues').push({ ...structuredClone(table('issues').find((i) => i.id === 'i-web-5')!), id: 'i-web-7', key: 'WEB-7', number: 7, title: 'Next up', place: 'cycle', cycle_id: 'cy-2' })
signInAs(PEOPLE.member)
await mountApp('/issues')
await more('Cycle')
check('cycles are offered as they are today, and by name', !!option('Current cycle') && !!option('Upcoming cycle') && !!option('Not in a cycle') && !!option('Cycle 1 (current)'),
  options().map((o) => o.textContent).join())
await click(option('Upcoming cycle'))
check('the upcoming cycle is kept as such, not as the one it is now', await waitFor(() => query().get('cycles') === 'upcoming') &&
  await waitFor(() => listed() === 'WEB-7'), location.search + listed())
await click(option('Cycle 1 (current)'))
check('…with a cycle by name beside it', await waitFor(() => query().get('cycles') === 'upcoming,cy-1') && await waitFor(() => listed() === 'WEB-2,WEB-3,WEB-4,WEB-7'), listed())
await closePopover()
check('a filter in use has a chip', chip('Cycle')?.textContent === 'Cycle: 2', chip('Cycle')?.textContent)
await click(chip('Cycle')?.querySelector('.MuiChip-deleteIcon'))
check('…whose cross clears it', await waitFor(() => !query().has('cycles') && !chip('Cycle')), location.search)

await more('Epic')
await click(option('WEB-1 Launch the new site'))
check('an epic finds its issues and their sub-tasks', await waitFor(() => listed() === 'WEB-2,WEB-4'), listed())
await closePopover()
await click(button('Clear'))
await more('Story points')
await type('At least', '2')
await type('At most', '3')
await closePopover()
check('story points in a range', await waitFor(() => query().get('points') === '2..3' && listed() === 'WEB-3,WEB-5,WEB-7') && chip('Story points')?.textContent === 'Story points: 2 – 3',
  location.search + listed())
await mountApp('/issues?due=2026-10-01..2026-10-20')
check('a date range reads as one', await waitFor(() => listed() === 'WEB-5,WEB-7') && !!chip('Due date')?.textContent?.includes('–'), chip('Due date')?.textContent)

await mountApp('/issues')
await click(chip('Status'))
await click(option('To Do'))
check('a status several projects have is one choice', await waitFor(() => query().get('statuses') === 'st-web-todo,st-ops-todo') &&
  await waitFor(() => listed() === 'OPS-1,WEB-4,WEB-7'), location.search + listed())
await closePopover()
await click(chip('Project'))
await click(option('Operations'))
check('…narrowed with the project', await waitFor(() => query().get('statuses') === 'st-ops-todo' && query().get('projects') === 'pr-ops'), location.search)

// ---------------- custom fields ----------------
reset()
customFields()
signInAs(PEOPLE.member)
await mountApp('/issues')
await more('Severity')
await click(option('High, really'))
check('a custom field filters, whatever its options are called', await waitFor(() => listed() === 'WEB-5'), location.search + listed())
await closePopover()
const shared = location.search
await mountApp(`/issues${shared}`)
check('…also opened from a link', await waitFor(() => listed() === 'WEB-5') && chip('Severity')?.textContent === 'Severity: High, really', chip('Severity')?.textContent)
await mountApp('/issues?cf.f-eff=5..')
check('…a number by its range', await waitFor(() => listed() === 'WEB-5'), listed())
await mountApp('/issues?cf.f-gone=x')
check('a field deleted since is ignored, and can be cleared', await waitFor(() => listed().split(',').length === 8) && !!chip('Deleted field'), listed())

// ---------------- grouping and columns ----------------
await mountApp('/issues')
await pickSelect('Group by', 'Assignee')
check('grouped by assignee, with counts and points, unassigned last', await waitFor(() => query().get('group') === 'assignee' &&
  groups() === 'Amna Khan1 issue | Sara Iqbal3 issues · 8 points | Unassigned4 issues · 3 points'), groups())
await click(document.querySelector('[data-group="Unassigned"]'))
check('a group folds away', await waitFor(() => listed() === 'OPS-1,WEB-2,WEB-4,WEB-5'), listed())
await pickSelect('Group by', 'Severity')
check('grouped by a custom field, in its options’ order', await waitFor(() => groups() === 'Low1 issue · 1 point | High, really1 issue · 3 points | No Severity6 issues · 7 points'), groups())
await pickSelect('Group by', 'No grouping')
check('…and back to a plain list', await waitFor(() => !groups() && !query().has('group')), groups())

check('the usual columns', headers() === 'Key,Summary,Project,Status,Assignee,Priority,Points,Due,Updated', headers())
await click(button('Columns'))
for (const c of ['Project', 'Points', 'Due', 'Updated', 'Epic', 'Severity']) await click(option(c))
check('columns are chosen, custom fields too', await waitFor(() => headers() === 'Key,Summary,Status,Assignee,Priority,Epic,Severity'), headers())
check('…and shown', document.querySelector('[data-issue="WEB-4"]')?.textContent?.includes('Launch the new site') &&
  document.querySelector('[data-issue="WEB-5"]')?.textContent?.includes('High, really'), document.querySelector('[data-issue="WEB-5"]')?.textContent)
await click(button('Usual columns'))
check('…and put back', await waitFor(() => headers().includes('Updated') && !query().has('columns')), headers())
const cells = (key: string) => [...document.querySelectorAll(`[data-issue="${key}"] td`)].map((c) => c.textContent)
check('the summary is the title alone', cells('WEB-2')[2] === 'Hero banner' && !cells('WEB-2').includes('frontend'), cells('WEB-2').join('|'))
await mountApp('/issues?columns=status,labels')
check('…labels are in their own column', await waitFor(() => headers() === 'Key,Summary,Status,Labels') &&
  await waitFor(() => cells('WEB-2')[2] === 'Hero banner' && cells('WEB-2')[4] === 'frontend'), cells('WEB-2').join('|'))

// ---------------- saved filters ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/issues?projects=pr-web&cycles=current&group=status&columns=status,due&sort=priority')
await click(button('Saved filters'))
await click(menuItem('Save as a new filter…'))
await click(button('Save', dialog()!))
check('it needs a name', !!dialog()?.textContent?.includes('Give it a name') && !captured.inserts.some((i) => i.table === 'saved_filters'))
await type('Name', 'This cycle')
await choose('Who can see it', 'People on the filtered projects', dialog()!)
check('sharing with the filter’s projects says which', !!dialog()?.textContent?.includes('Everyone who can see Website'), dialog()?.textContent)
await click(button('Save', dialog()!))
const saved = captured.inserts.find((i) => i.table === 'saved_filters')?.rows[0]
check('a saved filter keeps the filter, sort, grouping and columns, and who sees it', saved?.name === 'This cycle' && saved.visibility === 'projects' &&
  JSON.stringify(saved.query) === '{"projects":["pr-web"],"cycles":["current"],"columns":["status","due"],"sort":"priority","group":"status"}', JSON.stringify(saved))
const id = String(table('saved_filters')[0]?.id)
const bar = () => document.querySelector('[data-saved-filter]')?.textContent ?? ''
check('…and is the one open', await waitFor(() => query().get('saved') === id && bar() === 'This cycle'), bar())
await pickSelect('Group by', 'Priority')
check('a change to it can be saved or undone', await waitFor(() => bar() === 'This cycle(edited)Save changesUndo'), bar())
await click(button('Undo'))
check('…undone', await waitFor(() => query().get('group') === 'status' && bar() === 'This cycle'), location.search)
await pickSelect('Group by', 'Priority')
await waitFor(() => !!button('Save changes'))
await click(button('Save changes'))
check('…saved', await waitFor(() => bar() === 'This cycle') && (table('saved_filters')[0].query as { group: string }).group === 'priority', bar())
await pickSelect('Group by', 'Type')
await waitFor(() => !!button('Save changes'))
failNext('saved_filters.update', { code: '23514', message: 'Filter by a project first, to share the filter with its people.' })
await click(button('Save changes'))
check('…a refusal is said', await waitFor(() => text().includes('Filter by a project first')) && bar().includes('(edited)'))

await click(button('Saved filters'))
await click(button('Edit This cycle'))
await choose('Who can see it', 'Specific people', dialog()!)
await click(button('Save', dialog()!))
check('sharing with people asks which', !!dialog()?.textContent?.includes('Choose who can see it'))
const input = field('People', dialog()!)?.querySelector('input')
input?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
await settle()
check('…anyone in the company but you', !!option('Hina Raza') && !option('Sara Iqbal') && !option('Zara Ali'), options().map((o) => o.textContent).join())
await click(option('Hina Raza'))
await click(button('Save', dialog()!))
check('…and only that changes, not the filter', await waitFor(() => table('saved_filters')[0].visibility === 'people') &&
  JSON.stringify(captured.updates.filter((u) => u.table === 'saved_filters').at(-1)?.values) === '{"name":"This cycle","visibility":"people","shared_with":["p-hina"]}',
  JSON.stringify(captured.updates.at(-1)))

signInAs(PEOPLE.outsider)
await mountApp('/issues')
await click(button('Saved filters'))
const item = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => m.textContent?.includes('This cycle'))
check('someone it names sees it, with whose it is, to pin but not change', !!item()?.textContent?.includes('Sara Iqbal') && !!button('Pin This cycle') &&
  !button('Edit This cycle') && !button('Delete This cycle'))
await click(item())
check('…and opens it as it was saved', await waitFor(() => query().get('group') === 'priority' && query().get('saved') === id && headers() === 'Key,Summary,Status,Due'), location.search)
await pickSelect('Group by', 'Type')
check('…their changes are theirs alone', await waitFor(() => bar() === 'This cycle(edited)Undo'), bar())
signInAs(PEOPLE.viewer)
await mountApp('/issues')
await click(button('Saved filters'))
check('someone it doesn’t name doesn’t', !item() && !!menuItem('No saved filters yet'))

signInAs(PEOPLE.member)
await mountApp(`/issues?saved=${id}`)
await click(button('Saved filters'))
await click(button('Delete This cycle'))
check('deleting asks first', !!dialog()?.textContent?.includes('for everyone who can see it') && table('saved_filters').length === 1)
await click(button('Delete', dialog()!))
check('…then it’s gone', await waitFor(() => !table('saved_filters').length && !query().has('saved')), location.search)

// ---------------- leaving, and a phone ----------------
await mountApp('/issues')
await type('Search issues', 'half a wo')
await click(document.querySelector('.MuiDrawer-root a[aria-label="Todos"]'))
await new Promise((r) => setTimeout(r, 500))
check('leaving while typing a search doesn’t come back', location.pathname === '/todos', location.pathname)

reset()
customFields()
setScreen({ width: 390 })
signInAs(PEOPLE.member)
await mountApp('/issues?columns=status,release,cf.f-sev&group=release')
check('on a phone the groups hold cards, with the chosen columns', await waitFor(() => groups() === 'v1.0 · Website2 issues · 7 points | No release6 issues · 4 points') &&
  !!document.querySelector('[data-issue="WEB-2"]')?.textContent?.includes('Release: v1.0') &&
  !!document.querySelector('[data-issue="WEB-5"]')?.textContent?.includes('Severity: High, really') && !document.querySelector('table'), groups())

done()
