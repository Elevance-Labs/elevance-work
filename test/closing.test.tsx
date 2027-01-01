// Closing an issue that is flagged or has sub-tasks still open: what's in the
// way is asked about first, cleared from the prompt, and only then is it
// closed. From the issue, a card's menu, a sub-task's status and the worklog.
import { setupDom, reporter, button, click, menuItem, freezeToday, waitFor, field, options, settleLazy, text, labelled } from './setup'
setupDom()

const { mountApp } = await import('./app')
const { reset, signInAs, captured, failNext, table, PEOPLE, TODAY } = await import('./mockSupabase')
const { closingNeeds } = await import('../src/lib/workflow')

const { check, done } = reporter()
freezeToday(TODAY)

const stored = (id: string) => table('issues').find((i) => i.id === id)!
const updates = () => captured.updates.filter((u) => u.table === 'issues')
const card = (key: string) => document.querySelector<HTMLElement>(`[data-issue="${key}"]`)
const prompt = () => document.querySelector('#closing-title')?.closest<HTMLElement>('[role="dialog"]') ?? null
const title = () => document.querySelector('#closing-title')?.textContent
const says = (words: string) => !!prompt()?.textContent?.includes(words)
const disabled = (name: string) => (button(name, prompt()!) as HTMLButtonElement | undefined)?.disabled
const flag = (id: string, reason: string) =>
  Object.assign(stored(id), { flag_reason: reason, flagged_by: 'p-amna', flagged_at: new Date().toISOString() })
const pickStatus = async (name: string) => {
  const view = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) => field('Status', d))!
  field('Status', view)?.querySelector('[role="combobox"]')?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await waitFor(() => options().length > 0)
  await click(options().find((o) => o.textContent?.includes(name)))
}

// ---------------- the words ----------------
check('nothing in the way needs nothing', closingNeeds(false, 0) === null)
check('a flag, sub-tasks, or both', closingNeeds(true, 0) === 'remove its flag' && closingNeeds(false, 1) === 'close its open sub-task' &&
  closingNeeds(true, 2) === 'remove its flag and close its open sub-tasks')

// ---------------- from the issue: both ----------------
reset()
flag('i-web-2', 'Waiting on the brand team')
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles?issue=WEB-2')
await settleLazy()
await pickStatus('Done')
check('closing it asks first', await waitFor(() => title() === 'WEB-2 can’t be closed yet'), title())
check('…for both', says('First remove its flag and close its open sub-task.'), prompt()?.textContent)
check('…naming the reason and the sub-task', says('Waiting on the brand team') && says('WEB-4') && says('Headline copy'))
check('…saving nothing, and not closing it yet', updates().length === 0 && disabled('Close WEB-2') === true)
await click(button('Remove the flag on WEB-2', prompt()!))
check('its flag is removed from there', await waitFor(() => says('First close its open sub-task.')) && stored('i-web-2').flag_reason === null)
failNext('issues.update', { code: '42501', message: 'permission denied for table issues' })
await click(button('Close WEB-4 as Done', prompt()!))
check('a refused sub-task says why, and stays open', await waitFor(() => says("You don't have permission to do that.")) &&
  disabled('Close WEB-2') === true)
await click(button('Close WEB-4 as Done', prompt()!))
check('the sub-task is closed from there', await waitFor(() => title() === 'Close WEB-2?') && stored('i-web-4').status_id === 'st-web-done')
check('…its parent not until it’s asked to', stored('i-web-2').status_id === 'st-web-doing' && disabled('Close WEB-2') === false)
await click(button('Close WEB-2', prompt()!))
check('then it closes', await waitFor(() => !prompt() && stored('i-web-2').status_id === 'st-web-done'))

// ---------------- a card: only a flag, only sub-tasks, neither ----------------
reset()
flag('i-web-2', 'Waiting on the brand team')
Object.assign(stored('i-web-4'), { status_id: 'st-web-done', resolved_at: '2026-10-16T10:00:00Z' })
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles?view=board')
await waitFor(() => card('WEB-2'))
await click(button('Move WEB-2'))
await click(menuItem('Done'))
check('a flagged card asks for its flag alone', await waitFor(() => says('First remove its flag.')) && !says('WEB-4'), prompt()?.textContent)
await click(button('Cancel', prompt()!))
check('cancelled, nothing changes', await waitFor(() => !prompt()) && updates().length === 0)
await click(button('Move WEB-2'))
await click(menuItem('In Review'))
check('another status asks nothing', await waitFor(() => stored('i-web-2').status_id === 'st-web-review') && !prompt())
await click(button('Move WEB-2'))
await click(menuItem('Done'))
await waitFor(() => prompt())
await click(button('Remove the flag on WEB-2', prompt()!))
await waitFor(() => disabled('Close WEB-2') === false)
await click(button('Close WEB-2', prompt()!))
check('cleared, the card is closed, its flag gone', await waitFor(() => stored('i-web-2').status_id === 'st-web-done') &&
  await waitFor(() => !card('WEB-2')?.querySelector('[data-flagged]')))

// ---------------- a sub-task of its own, flagged ----------------
reset()
flag('i-web-4', 'Wording')
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles?view=board')
await waitFor(() => card('WEB-2'))
await click(button('Move WEB-2'))
await click(menuItem('Done'))
check('a flagged sub-task has its flag removed first', await waitFor(() => says('First close its open sub-task.')) && says('Wording') &&
  !button('Close WEB-4 as Done', prompt()!))
await click(button('Remove the flag on WEB-4', prompt()!))
check('…then it can be closed', await waitFor(() => button('Close WEB-4 as Done', prompt()!)) && disabled('Close WEB-2') === true)

// ---------------- which done status ----------------
const wontDo = () => table('project_statuses').push({ id: 'st-web-wont', project_id: 'pr-web', name: 'Won’t do', category: 'done', position: 4, column_id: 'col-web-done' })
const choices = () => [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent).join()
reset()
wontDo()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles?issue=WEB-2')
await settleLazy()
await pickStatus('Done')
await waitFor(() => prompt())
await click(button('Close WEB-4 as…', prompt()!))
check('with several done statuses a sub-task is asked which', await waitFor(() => choices() === 'Done,Won’t do') && updates().length === 0, choices())
await click(menuItem('Won’t do'))
check('…and takes the one picked, not its parent’s', await waitFor(() => title() === 'Close WEB-2?') && stored('i-web-4').status_id === 'st-web-wont' &&
  says('Won’t do'), String(stored('i-web-4').status_id))
await click(button('Close WEB-2', prompt()!))
check('…which keeps its own', await waitFor(() => stored('i-web-2').status_id === 'st-web-done') && stored('i-web-4').status_id === 'st-web-wont')
reset()
wontDo()
table('projects').find((p) => p.id === 'pr-web')!.restricted_workflow = true
table('status_transitions').push(
  { project_id: 'pr-web', from_status_id: 'st-web-doing', to_status_id: 'st-web-done' },
  { project_id: 'pr-web', from_status_id: 'st-web-todo', to_status_id: 'st-web-wont' })
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles?issue=WEB-2')
await settleLazy()
await pickStatus('Done')
check('a restricted workflow offers only what it allows', await waitFor(() => button('Close WEB-4 as Won’t do', prompt()!)) &&
  !button('Close WEB-4 as…', prompt()!))

// ---------------- a restricted workflow ----------------
reset()
table('projects').find((p) => p.id === 'pr-web')!.restricted_workflow = true
table('status_transitions').push({ project_id: 'pr-web', from_status_id: 'st-web-doing', to_status_id: 'st-web-done' })
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles?view=board')
await waitFor(() => card('WEB-2'))
await click(button('Move WEB-2'))
await click(menuItem('Done'))
check('a sub-task the workflow won’t close from where it is says so', await waitFor(() => says('The workflow doesn’t close it from this status')) &&
  !button('Close WEB-4 as Done', prompt()!))

// ---------------- the page is behind ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles?view=board')
await waitFor(() => card('WEB-2'))
Object.assign(stored('i-web-4'), { status_id: 'st-web-done', resolved_at: '2026-10-16T10:00:00Z' })
await click(button('Move WEB-2'))
await click(menuItem('Done'))
check('a sub-task someone else just closed isn’t asked about', await waitFor(() => stored('i-web-2').status_id === 'st-web-done') && !prompt())
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/cycles?view=board')
await waitFor(() => card('WEB-3') && card('WEB-2'))
Object.assign(stored('i-web-4'), { status_id: 'st-web-done', resolved_at: '2026-10-16T10:00:00Z' })
await mountApp('/projects/WEB/cycles?view=board')
await waitFor(() => card('WEB-2'))
flag('i-web-2', 'Just now')
await click(button('Move WEB-2'))
await click(menuItem('Done'))
check('a flag the page hasn’t seen is refused by the database, in words', await waitFor(() => text().includes("WEB-2 can't be closed yet: remove its flag.")) &&
  stored('i-web-2').status_id === 'st-web-doing')

// ---------------- the worklog, several at once ----------------
reset()
flag('i-web-5', 'Pricing not agreed')
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/worklog')
await waitFor(() => card('WEB-5') && card('WEB-6'))
await click(button('Move WEB-6'))
await click(menuItem('Done'))
check('nothing in the way: closed in the Worklog without asking', await waitFor(() => stored('i-web-6').status_id === 'st-web-done') && !prompt())
await click(button('Move WEB-5'))
await click(menuItem('Done'))
check('a flagged one asks there too', await waitFor(() => title() === 'WEB-5 can’t be closed yet') && says('Pricing not agreed'))
await click(button('Remove the flag on WEB-5', prompt()!))
await waitFor(() => disabled('Close WEB-5') === false)
await click(button('Close WEB-5', prompt()!))
check('…and then closes it', await waitFor(() => stored('i-web-5').status_id === 'st-web-done'))

reset()
flag('i-web-5', 'Pricing not agreed')
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/worklog')
await waitFor(() => card('WEB-5') && card('WEB-6'))
await click(labelled('Select WEB-5'))
await click(labelled('Select WEB-6'))
await click(button('Move WEB-5'))
await click(menuItem('Done'))
check('of several, only what’s held is asked about', await waitFor(() => title() === 'WEB-5 can’t be closed yet') && !says('WEB-6') &&
  disabled('Close 2 issues') === true && updates().length === 0, prompt()?.textContent)
await click(button('Remove the flag on WEB-5', prompt()!))
await waitFor(() => disabled('Close 2 issues') === false)
await click(button('Close 2 issues', prompt()!))
check('…and they close together', await waitFor(() => stored('i-web-5').status_id === 'st-web-done' && stored('i-web-6').status_id === 'st-web-done'))

done()
