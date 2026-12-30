// A project's saved filters: saved on the Worklog, the Board or a cycle, used
// on all three; naming, changing, sharing, deleting, and who may.
import { setupDom, reporter, text, button, click, dialog, type, typeInto, menuItem, freezeToday, waitFor, labelled, settle } from './setup'
setupDom()

const { mountApp, location } = await import('./app')
const { reset, signInAs, captured, table, failNext, PEOPLE, TODAY } = await import('./mockSupabase')

const { check, done } = reporter()
freezeToday(TODAY)

const query = () => new URLSearchParams(location.search)
const shown = () => [...new Set([...document.querySelectorAll('[data-issue]')].map((r) => r.getAttribute('data-issue')))].sort().join()
const saver = () => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Saved filters'))
const says = () => saver()?.getAttribute('aria-label') ?? ''
const item = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => m.textContent?.includes(name))
const filterBox = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Filter"]')
const rows = () => table('project_filters')
const open = async (name: string) => {
  await click(saver())
  await waitFor(() => !!item(name))
  await click(item(name))
}

// ---------------- saving one on a cycle ----------------
reset()
window.localStorage.removeItem('elevance.work.cycle-view')
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles?group=owner')
await waitFor(() => text().includes('Headline copy'))
const every = shown()
await click(saver())
check('nothing saved yet, and nothing to save until something narrows the page', !!item('No saved filters yet') &&
  menuItem('Save as a new filter…')?.getAttribute('aria-disabled') === 'true')
await mountApp('/projects/WEB/cycles?group=owner&people=p-sara&flagged=yes&q=hero')
await waitFor(() => !!saver())
await click(saver())
check('…the avatars, the search and Flagged not being Filter’s', menuItem('Save as a new filter…')?.getAttribute('aria-disabled') === 'true')
await mountApp('/projects/WEB/cycles?group=owner&people=p-sara&status=st-web-doing')
await waitFor(() => text().includes('Hero banner'))
const mine = shown()
await click(saver())
await click(menuItem('Save as a new filter…'))
await click(button('Save', dialog()!))
check('it needs a name', !!dialog()?.textContent?.includes('Give it a name') && !rows().length)
await type('Name', ' Doing ')
check('…and is shared with the project unless switched off', !!dialog()?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked)
await click(button('Save', dialog()!))
await waitFor(() => !!rows().length)
const id = String(rows()[0]?.id)
check('it keeps the Filter button’s fields only, not who the avatars pick', rows()[0].name === 'Doing' && rows()[0].shared === true && rows()[0].project_id === 'pr-web' &&
  JSON.stringify(rows()[0].query) === '{"status":"st-web-doing"}', JSON.stringify(rows()[0]))
check('…and is the one applied', await waitFor(() => query().get('saved') === id && says() === 'Saved filters: Doing'), says())

// ---------------- applying, changing, undoing ----------------
await click(saver())
await click(menuItem('Stop using “Doing”'))
check('letting go of it clears its fields, nothing else', await waitFor(() => !query().has('saved') && !query().has('status')) &&
  query().get('group') === 'owner' && query().get('people') === 'p-sara' && says() === 'Saved filters', location.search)
await click(button('Only Sara Iqbal'))
await waitFor(() => !query().has('people') && shown() === every)
await click(button('Only Amna Khan'))
await waitFor(() => query().get('people') === 'p-amna')
await open('Doing')
check('one click applies it, the avatars and grouping left as they are', await waitFor(() => query().get('saved') === id && query().get('status') === 'st-web-doing') &&
  query().get('people') === 'p-amna' && query().get('group') === 'owner', location.search)
await click(button('Only Amna Khan'))
check('…its issues whoever’s they are', await waitFor(() => shown() === mine) && says() === 'Saved filters: Doing', shown())
await typeInto('Filter this board', 'hero')
await waitFor(() => query().get('q') === 'hero')
check('searching isn’t a change to it', says() === 'Saved filters: Doing' && !button('Save changes'), says())
const alsoReview = async () => {
  await click(button(says().endsWith('edited') ? 'Filter: 2 fields in use' : 'Filter: 1 field in use'))
  await click(button('Status: 1 chosen', filterBox()!))
  await click([...filterBox()!.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'In Review'))
  await click(document.querySelector('.MuiPopover-root .MuiBackdrop-root'))
  await settle()
}
await alsoReview()
check('a field changed can be saved or undone', await waitFor(() => says() === 'Saved filters: Doing, edited') && !!button('Save changes') && !!button('Undo'), says())
await click(button('Undo'))
check('…undone, the search kept', await waitFor(() => says() === 'Saved filters: Doing') && query().get('status') === 'st-web-doing' && query().get('q') === 'hero', location.search)
await alsoReview()
failNext('project_filters.update', { code: '42501', message: 'permission denied' })
await click(button('Save changes'))
check('a refusal is said', await waitFor(() => text().includes("You don't have permission to do that.")) && says().endsWith('edited'))
await click(button('Save changes'))
check('…saved', await waitFor(() => says() === 'Saved filters: Doing') &&
  JSON.stringify(captured.updates.filter((u) => u.table === 'project_filters').at(-1)?.values) === '{"query":{"status":"st-web-doing,st-web-review"}}',
  JSON.stringify(rows()[0].query))

// ---------------- the same one on the Board and the Worklog ----------------
const status = () => query().get('status') === 'st-web-doing,st-web-review' && query().get('saved') === id
await mountApp('/projects/WEB/board?q=hero')
await waitFor(() => !!saver())
await open('Doing')
check('the Board has it', await waitFor(status) && says() === 'Saved filters: Doing' && labelled('Filter this board')?.value === 'hero', location.search)
await mountApp('/projects/WEB/worklog?people=p-sara')
await waitFor(() => !!saver() && text().includes('Worklog'))
await open('Doing')
check('…and the Worklog', await waitFor(status) && query().get('people') === 'p-sara', location.search)
await click(button('Clear filters'))
check('…whose Clear filters clears all of it', await waitFor(() => location.search === '') && says() === 'Saved filters', location.search)

// Saved on the Worklog; a parent named on a cycle where nothing is under it, a Done status on the Worklog.
rows().push({ id: 'pf-far', project_id: 'pr-web', name: 'Far', query: { parent: 'i-web-6', status: 'st-web-done' }, shared: true, created_by: 'p-amna', created_at: '' },
  { id: 'pf-ops', project_id: 'pr-ops', name: 'Elsewhere', query: { labels: 'x' }, shared: true, created_by: 'p-amna', created_at: '' },
  { id: 'pf-amna', project_id: 'pr-web', name: 'Amna’s own', query: { labels: 'x' }, shared: false, created_by: 'p-amna', created_at: '' })
await open('Far')
await waitFor(() => query().get('saved') === 'pf-far')
await click(button('Filter: 2 fields in use'))
await click(button('Status: 1 chosen', filterBox()!))
check('a done status asked for can be unticked on the Worklog', !![...filterBox()!.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'Done'))
await mountApp('/projects/WEB/cycles')
await waitFor(() => text().includes('Headline copy'))
await click(saver())
check('another project’s, and someone’s private one, aren’t here', await waitFor(() => !!item('Far')) && !item('Elsewhere') && !item('Amna’s own'))
check('…a shared one says whose, and isn’t a member’s to change', !!item('Far')?.textContent?.includes('Shared by Amna Khan') && !button('Edit Far') && !button('Delete Far') &&
  !!button('Edit Doing'))
await click(item('Far'))
await waitFor(() => query().get('saved') === 'pf-far')
await click(button('Filter: 2 fields in use'))
await click(button('Parent: 1 chosen', filterBox()!))
check('a parent nothing here is under is still named', await waitFor(() => !!filterBox()?.textContent?.includes('WEB-6 ')), filterBox()?.textContent)
await click(button('Clear Parent', filterBox()!))
check('someone else’s, changed, is only yours to undo', await waitFor(() => says() === 'Saved filters: Far, edited') && !button('Save changes') && !!button('Undo'), says())

// ---------------- renaming and unsharing ----------------
await mountApp('/projects/WEB/cycles')
await waitFor(() => !!saver())
await click(saver())
await click(button('Edit Doing'))
await type('Name', 'Hero work')
await click(dialog()?.querySelector('input[type="checkbox"]'))
await click(button('Save', dialog()!))
check('its creator renames and unshares it, the filter untouched', await waitFor(() => rows()[0].name === 'Hero work') &&
  JSON.stringify(captured.updates.at(-1)?.values) === '{"name":"Hero work","shared":false}', JSON.stringify(captured.updates.at(-1)))
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/cycles')
await waitFor(() => !!saver())
await click(saver())
check('…then nobody else sees it', await waitFor(() => !!item('Far')) && !item('Hero work') && !!item('Amna’s own')?.textContent?.includes('Only you'))

// ---------------- a viewer ----------------
signInAs(PEOPLE.viewer)
await mountApp('/projects/WEB/cycles?labels=frontend')
await waitFor(() => !!saver())
await click(saver())
check('a viewer applies shared ones', await waitFor(() => !!item('Far')) && !button('Edit Far'))
await click(menuItem('Save as a new filter…'))
check('…and saves only for themselves', !!dialog() && !dialog()?.querySelector('input[type="checkbox"]'))
await type('Name', 'Omar’s')
await click(button('Save', dialog()!))
check('…private', await waitFor(() => rows().some((f) => f.name === 'Omar’s' && f.shared === false)))

// ---------------- deleting ----------------
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/cycles?saved=pf-far&labels=frontend')
await waitFor(() => says().startsWith('Saved filters: Far'))
await click(saver())
await click(button('Delete Far'))
check('deleting asks first', !!dialog()?.textContent?.includes('for everyone on the project') && rows().some((f) => f.id === 'pf-far'))
await click(button('Delete', dialog()!))
check('…then it’s gone, what’s filtered left as it is', await waitFor(() => !rows().some((f) => f.id === 'pf-far') && !query().has('saved')) &&
  query().get('labels') === 'frontend' && says() === 'Saved filters', location.search)

done()
