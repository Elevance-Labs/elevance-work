// Creating issues and working on one: the create dialog, every field in the
// issue view, comments, sub-tasks, links, watching, attachments (stored in
// the attachments bucket, then a row) and docs (links), and deleting.
import {
  setupDom, reporter, text, button, click, dialog, type, typeInto, choose, labelled, submit, settleLazy, write, pickFile, menuItem,
  freezeToday, settle, waitFor, setScreen, field,
  options,
} from './setup'
setupDom()

const { mountApp, location } = await import('./app')
const { reset, signInAs, captured, failNext, latency, table, PEOPLE, TODAY } = await import('./mockSupabase')

const { check, done } = reporter()
freezeToday(TODAY)

// Create asks what to make; 1 is an issue.
async function openCreateIssue() {
  await click(button('Create'))
  await waitFor(() => document.querySelector('[data-create]'), 4000)
  document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: '1', bubbles: true }))
  await waitFor(() => dialog()?.textContent?.includes('Create issue'), 4000)
}
const lastInsert = (t: string) => captured.inserts.filter((i) => i.table === t).at(-1)?.rows[0]
const lastUpdate = (t: string) => captured.updates.filter((u) => u.table === t).at(-1)

// Opens a person field and picks someone.
const pickPerson = async (label: string, name: string, root: ParentNode = dialog()!) => {
  const input = field(label, root)?.querySelector('input')
  input?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await click(input)
  await waitFor(() => options().length > 0)
  const names = options().map((o) => o.textContent).join()
  await click(options().find((o) => o.textContent?.includes(name)))
  return names
}

// ---------------- the create dialog ----------------
// An admin (or manager) says where it goes: the worklog unless they choose.
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/issues')
await openCreateIssue()
await settleLazy()
await choose('Project', 'Website (WEB)')
await type('Summary', 'Planned straight in')
check('an admin chooses where it goes, the worklog to start with', await waitFor(() => !!field('Goes to', dialog()!)) &&
  !!field('Goes to', dialog()!)?.textContent?.includes('Worklog'))
await choose('Goes to', 'Cycle 1 (current)')
const inserted = captured.inserts.length
await submit(field('Summary', dialog()!)?.querySelector('input'))
check('…a cycle’s issue needs an owner', !!dialog()?.textContent?.includes('Choose an owner') && captured.inserts.length === inserted, dialog()?.textContent)
await pickPerson('Owner', 'Sara Iqbal')
await click(button('Create', dialog()!))
check('…into the current cycle', lastInsert('issues')?.place === 'cycle' && lastInsert('issues')?.cycle_id === 'cy-1', JSON.stringify(lastInsert('issues')))
await mountApp('/projects/WEB/cycles?issue=WEB-5')
await settleLazy()
await waitFor(() => !!button('More actions', dialog()!) && !!field('Release', dialog()!))
check('an issue has no Place field: it moves from its menu', !dialog()?.textContent?.includes('Place'))
await click(button('More actions', dialog()!))
await click(menuItem('Move…'))
const places = () => [...document.querySelectorAll('[aria-label="Move to"] label')].map((l) => l.textContent)
check('Move… offers everywhere else it can go', places().join() === 'Triage,Board,Cycle 1 (current),Cycle 2 (upcoming)', places().join())
await click(button('Move', dialog()!))
check('…asking where', !!dialog()?.textContent?.includes('Choose where to move it'))
failNext('issues.update', { code: '42501', message: 'Only admins and managers move issues.' })
await click(document.querySelector('[aria-label="Move to"] input[value="board"]'))
await click(button('Move', dialog()!))
check('…and says why it couldn\'t', !!dialog()?.textContent?.includes('Only admins and managers move issues.'), dialog()?.textContent)
await click(button('Move', dialog()!))
check('…and moves the issue, then closes', await waitFor(() => !document.querySelector('[aria-label="Move to"]')) && JSON.stringify(lastUpdate('issues')?.values) === '{"place":"board","cycle_id":null}',
  JSON.stringify(lastUpdate('issues')))

reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/issues')
await openCreateIssue()
await settleLazy()
check('Create opens the create dialog', dialog()?.textContent?.includes('Create issue'), dialog()?.textContent?.slice(0, 80))
await click(button('Create', dialog()!))
check('a summary is required (the browser holds the form back)', !captured.inserts.some((i) => i.table === 'issues'))
await choose('Project', 'Website (WEB)')
await type('Summary', 'Cookie banner')
await write('Description', '<p>Needed for <strong>GDPR</strong></p>')
await choose('Type', 'Bug')
await choose('Priority', 'High')
check('a member\'s goes to Triage to start with', !!field('Goes to', dialog()!)?.textContent?.includes('Triage') &&
  !!field('Goes to', dialog()!)?.textContent?.includes('admins and managers to accept'), field('Goes to', dialog()!)?.textContent ?? 'no field')
field('Goes to', dialog()!)?.querySelector('[role="combobox"]')?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
await waitFor(() => options().length > 0)
check('…or the Worklog, not the Board or a cycle', options().map((o) => o.textContent).join() === 'Triage,Worklog', options().map((o) => o.textContent).join())
await click(options().find((o) => o.textContent === 'Triage')!)
await click(button('Create', dialog()!))
const created = lastInsert('issues')
check('the issue is inserted with what was entered', created?.title === 'Cookie banner' && created.type_id === 't-bug' &&
  created.priority === 'high' && created.place === 'triage' && String(created.description).includes('<strong>GDPR</strong>'),
  JSON.stringify(created))
check('…and lands in Triage', table('issues').find((i) => i.title === 'Cookie banner')?.place === 'triage')
check('…in the project chosen', created?.project_id === 'pr-web', String(created?.project_id))
check('…and the dialog closes', await waitFor(() => !dialog()))
check('the list underneath reloads with it', await waitFor(() => text().includes('Cookie banner')))

reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/issues')
await openCreateIssue()
await settleLazy()
await choose('Project', 'Website (WEB)')
await choose('Type', 'Sub-task')
await type('Summary', 'Orphan')
await click(button('Create', dialog()!))
check('a sub-task needs a parent', dialog()?.textContent?.includes('A sub-task needs a parent issue.'))
check('…so nothing is sent', !captured.inserts.some((i) => i.table === 'issues'))

table('fields').push({ id: 'f-browser', project_id: 'pr-web', name: 'Browser', kind: 'select', options: ['Chrome', 'Safari'],
  issue_type_ids: null, required: true, position: 0 })
reset()
table('fields').push({ id: 'f-browser', project_id: 'pr-web', name: 'Browser', kind: 'select', options: ['Chrome', 'Safari'],
  issue_type_ids: null, required: true, position: 0 })
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/issues')
await openCreateIssue()
await settleLazy()
await choose('Project', 'Website (WEB)')
await type('Summary', 'Needs a browser')
await click(button('Create', dialog()!))
check('a required custom field holds the form back', !captured.inserts.some((i) => i.table === 'issues') &&
  /Browser\s*\*/.test(dialog()?.textContent ?? ''))
await choose('Browser', 'Safari')
await click(button('Create', dialog()!))
check('…and its value goes into custom, keyed by field', JSON.stringify(lastInsert('issues')?.custom) === '{"f-browser":"Safari"}',
  JSON.stringify(lastInsert('issues')))

reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/issues')
await openCreateIssue()
await settleLazy()
await choose('Project', 'Website (WEB)')
await type('Summary', 'Will fail')
failNext('issues.insert', { code: '23514', message: 'Only a member of this project can be assigned.' })
await click(button('Create', dialog()!))
check('the database’s refusal is shown in the dialog', dialog()?.textContent?.includes('Only a member of this project can be assigned.'))

// ---------------- owner and assignees ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/issues')
await openCreateIssue()
await settleLazy()
await choose('Project', 'Website (WEB)')
await type('Summary', 'Two of us')
await pickPerson('Assignees', 'Amna Khan')
await pickPerson('Owner', 'Sara Iqbal')
await click(button('Create', dialog()!))
check('a new issue has an owner and assignees', lastInsert('issues')?.assignee_id === 'p-sara' && JSON.stringify(lastInsert('issues')?.coassignee_ids) === '["p-amna"]',
  JSON.stringify(lastInsert('issues')))

reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/issues?issue=WEB-4')
await settleLazy()
check('the issue shows both fields', !!field('Owner', dialog()!) && !!field('Assignees', dialog()!) && !button('Make me the owner') && !button('Assign to me'))
await pickPerson('Assignees', 'Sara Iqbal')
check('picking yourself adds you beside the owner', JSON.stringify(lastUpdate('issues')?.values) === '{"coassignee_ids":["p-sara"]}' &&
  await waitFor(() => !!field('Assignees', dialog()!)?.textContent?.includes('Sara Iqbal')))
check('…each with a cross of their own, and none for everyone', !!field('Assignees', dialog()!)?.querySelector('.MuiChip-deleteIcon') &&
  !field('Assignees', dialog()!)?.querySelector('.MuiAutocomplete-clearIndicator'))
const ownersOffered = await pickPerson('Owner', 'Sara Iqbal')
check('you are first among the people to pick', ownersOffered.indexOf('Sara Iqbal') < ownersOffered.indexOf('Amna Khan'), ownersOffered)
check('…made the owner, you’re no longer an assignee', await waitFor(() => !field('Assignees', dialog()!)?.textContent?.includes('Sara Iqbal')) &&
  table('issues').find((i) => i.id === 'i-web-4')?.assignee_id === 'p-sara')
const offered = await pickPerson('Assignees', 'Amna Khan')
check('…and the owner isn’t offered as one', !offered.includes('Sara Iqbal') && JSON.stringify(lastUpdate('issues')?.values) === '{"coassignee_ids":["p-amna"]}', offered)

// Planned, it has an owner.
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/issues?issue=WEB-6')
await settleLazy()
await waitFor(() => !!button('More actions', dialog()!) && !!field('Owner', dialog()!))
await click(button('More actions', dialog()!))
await click(menuItem('Move…'))
const moving = () => document.querySelector('[aria-label="Move to"]')?.closest<HTMLElement>('[role="dialog"]')
await click(document.querySelector('[aria-label="Move to"] input[value="worklog"], [aria-label="Move to"] input[value="triage"]'))
check('Move… asks for no owner on the way to Triage', !field('Owner', moving()!))
await click(document.querySelector('[aria-label="Move to"] input[value="board"]'))
check('…but does for the Board', !!field('Owner', moving()!))
const updatesBefore = captured.updates.length
await submit(document.querySelector('[aria-label="Move to"] input'))
check('…and won’t go without', !!moving()?.textContent?.includes('Choose an owner') && captured.updates.length === updatesBefore, moving()?.textContent)
await pickPerson('Owner', 'Amna Khan', moving()!)
await click(button('Move', moving()!))
check('…moving it to its new owner', await waitFor(() => !moving()) &&
  JSON.stringify(lastUpdate('issues')?.values) === '{"place":"board","cycle_id":null,"assignee_id":"p-amna"}', JSON.stringify(lastUpdate('issues')?.values))
check('there, the owner can’t be cleared', await waitFor(() => !!field('Owner', dialog()!)?.querySelector('input')?.value) &&
  !field('Owner', dialog()!)?.querySelector('[aria-label="Clear"]') && !field('Owner', dialog()!)?.querySelector('.MuiAutocomplete-clearIndicator'))

// ---------------- the issue view ----------------
reset()
signInAs(PEOPLE.member)
const pastRelease = (id: string, name: string, day: string, status = 'released') =>
  ({ ...table('releases')[0], id, name, release_date: day, status, released_at: `${day}T10:00:00Z` })
table('releases').push(pastRelease('rl-08', 'v0.8', '2026-08-01'), pastRelease('rl-09', 'v0.9', '2026-09-01'),
  pastRelease('rl-07', 'v0.7', '2026-07-01', 'archived'))
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
check('an old project Issues address is the workspace list, filtered to the project, the issue still open',
  await waitFor(() => location.pathname === '/issues' && location.search.includes('projects=pr-web') && location.search.includes('issue=WEB-2')),
  location.pathname + location.search)
check('?issue=KEY opens the issue over the page', await waitFor(() => !!dialog()?.textContent?.includes('Hero banner')))
check('…with its parent epic in the breadcrumb', dialog()?.textContent?.includes('WEB-1'))
check('…with a way to open it as a page', !!dialog()?.querySelector('[aria-label="Open as a page"]'))
check('…its sub-task', dialog()?.textContent?.includes('Headline copy'))
const quick = () => [...(labelled('Add to this issue', dialog()!)?.querySelectorAll('.MuiButton-root') ?? [])].map((b) => b.textContent).join()
const headings = () => [...dialog()!.querySelectorAll('h2')].map((h) => h.textContent ?? '')
check('empty sections fold into one row of buttons under the title', quick() === 'Link issue,Attach,Add link,Add doc', quick())
check('…so no empty headings take room', !headings().some((h) => /^(Linked issues|Attachments|Docs)/.test(h)) &&
  !dialog()?.textContent?.includes('No links.') && !dialog()?.textContent?.includes('No files.'))
check('…while sections with something in them show', headings().some((h) => h.startsWith('Sub-tasks')) &&
  !!labelled('New todo', dialog()!) && !labelled('New todo', dialog()!)?.closest('[hidden]'))
await click(button('Link issue', dialog()!))
check('a button opens its section, ready to add', headings().includes('Linked issues') && !!button('Cancel', dialog()!) &&
  quick() === 'Attach,Add link,Add doc', quick())
check('…and Attach opens the file picker (a label for the issue’s file input)',
  button('Attach', dialog()!)?.tagName === 'LABEL' && button('Attach', dialog()!)?.getAttribute('for') === labelled('Attach files to the issue', dialog()!)?.id)
check('…and its comment', dialog()?.textContent?.includes('Use the new photo'))
check('…your todos on it, and your shared lists’', await waitFor(() => !!document.querySelector('[data-todo="td-2"]')) &&
  dialog()?.textContent?.includes('Show 1 done') && !dialog()?.textContent?.includes('Omar private todo'))
await typeInto('New todo', 'Call the studio', dialog()!)
await submit(labelled('New todo', dialog()!))
const issueTodo = captured.inserts.find((i) => i.table === 'todos')?.rows[0]
check('…and a todo added there is tied to the issue', issueTodo?.title === 'Call the studio' && issueTodo.issue_id === 'i-web-2',
  JSON.stringify(issueTodo))

await choose('Status', 'In Review', dialog()!)
check('changing the status saves it', lastUpdate('issues')?.values.status_id === 'st-web-review' &&
  JSON.stringify(lastUpdate('issues')?.filters) === '[["id","eq","i-web-2"]]', JSON.stringify(lastUpdate('issues')))
await choose('Priority', 'Highest', dialog()!)
check('…and the priority', lastUpdate('issues')?.values.priority === 'highest')
check('a member sees no Place field either', !dialog()?.textContent?.includes('Place'))
const releaseField = field('Release', dialog()!)
check('the release shows the days it has left', !!releaseField?.textContent?.includes('9 days left') &&
  releaseField?.getAttribute('data-release-due') === 'later', releaseField?.textContent ?? 'no release field')
// Its menu: the open releases, the released ones on request, the latest first.
const openRelease = async () => {
  const box = field('Release', dialog()!)?.querySelector('[role="combobox"]')
  box?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await waitFor(() => options().length > 0)
}
const releaseRows = () => options().map((o) => o.textContent).join()
const releaseSaves = captured.updates.length
await openRelease()
check('the release menu offers the open releases, not the past ones', releaseRows() === 'None,v1.0,Show past releases (2)', releaseRows())
await click(menuItem('Show past releases (2)'))
check('…which a click shows, the latest first, in the same menu',
  releaseRows() === 'None,v1.0,Hide past releases,v0.9 (released),v0.8 (released)', releaseRows())
check('…saving nothing', captured.updates.length === releaseSaves)
await click(menuItem('v0.8 (released)'))
check('…and one can be chosen', lastUpdate('issues')?.values.release_id === 'rl-08', JSON.stringify(lastUpdate('issues')))
await waitFor(() => !options().length && !!field('Release', dialog()!)?.textContent?.includes('v0.8 (released)'))
await openRelease()
check('an issue’s own past release is offered with the open ones', releaseRows() === 'None,v1.0,v0.8 (released),Show past releases (2)', releaseRows())
await click(menuItem('v0.8 (released)'))
await waitFor(() => !options().length)
latency.writeMs = 1500
await openRelease()
await click(menuItem('v1.0'))
const shownRelease = () => field('Release', dialog()!)?.querySelector('[role="combobox"]')?.textContent
check('a chosen release shows while it is still being saved', shownRelease() === 'v1.0' &&
  table('issues').find((i) => i.id === 'i-web-2')?.release_id === 'rl-08', shownRelease() ?? '')
await waitFor(() => table('issues').find((i) => i.id === 'i-web-2')?.release_id === 'rl-1', 4000)
latency.writeMs = 0
await settle()
failNext('issues.update', { code: '23514', message: 'Not that release.' })
await choose('Release', 'None', dialog()!)
check('…and a refused one goes back, saying why', await waitFor(() => shownRelease() === 'v1.0') && !!dialog()?.textContent?.includes('Not that release.'), shownRelease() ?? '')
await choose('Release', 'None', dialog()!)
check('…and the release', lastUpdate('issues')?.values.release_id === null)

await click(button('Change type', dialog()!))
check('the type icon offers the types of its level', !!menuItem('Bug') && !menuItem('Epic') && !menuItem('Sub-task'))
await click(menuItem('Bug'))
check('…and picking one saves it', lastUpdate('issues')?.values.type_id === 't-bug', JSON.stringify(lastUpdate('issues')))

await click(button('Change epic', dialog()!))
await click(button('Remove epic'))
check('the epic is removed from the breadcrumb', lastUpdate('issues')?.values.parent_id === null, JSON.stringify(lastUpdate('issues')))
check('…which then offers to add one', await waitFor(() => !!button('Add epic', dialog()!)))
const launch = table('issues').find((i) => i.id === 'i-web-1')!
launch.description = '<p>Processes orders</p>'
table('issues').push({ ...launch, id: 'i-web-90', number: 90, key: 'WEB-90', title: 'Vehicle Processing', description: '' })
await click(button('Add epic', dialog()!))
const epicPopover = () => [...document.querySelectorAll('.MuiPopover-root')].at(-1)!
const epicsFound = () => options().map((o) => o.textContent).join()
// In the box, as a person would be: without the focus it drops what's typed.
await waitFor(() => epicPopover().querySelector('input'))
epicPopover().querySelector('input')!.focus()
await type('Epic', 'hic PROCES', epicPopover())
check('an epic is found by any part of its title, not by its description',
  await waitFor(() => epicsFound() === 'WEB-90Vehicle Processing'), epicsFound())
document.activeElement?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
await click(epicPopover().querySelector('.MuiBackdrop-root'))
await waitFor(() => !document.querySelector('.MuiPopover-root'))
table('issues').splice(table('issues').findIndex((i) => i.id === 'i-web-90'), 1)

const titleEl = [...dialog()!.querySelectorAll('h1')].find((h) => h.textContent === 'Hero banner')
await click(titleEl)
const titleInput = () => labelled<HTMLTextAreaElement>('Summary', dialog()!)
check('the title is edited over its own text, which keeps its place', titleInput()?.value === 'Hero banner' && !!titleEl?.isConnected &&
  titleEl.parentElement === titleInput()?.parentElement && getComputedStyle(titleEl).visibility === 'hidden')
await typeInto('Summary', 'Hero banner,\ntake two', dialog()!)
check('…as one line of text, the box growing with it', titleInput()?.value === 'Hero banner, take two' &&
  titleEl?.textContent === 'Hero banner, take two\u200b', JSON.stringify(titleEl?.textContent))
labelled('Summary', dialog()!)!.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }))
await settle()
check('the summary is edited in place', lastUpdate('issues')?.values.title === 'Hero banner, take two', JSON.stringify(lastUpdate('issues')))

failNext('issues.update', { code: '23514', message: 'That status is not part of this project.' })
await choose('Status', 'In Progress', dialog()!)
check('a refused change says why', dialog()?.textContent?.includes('That status is not part of this project.'))

// Watching
const watchers = () => table('issue_watchers').filter((w) => w.issue_id === 'i-web-2' && w.profile_id === 'p-sara').length
await click(button('Stop watching', dialog()!))
check('Stop watching removes you', watchers() === 0)
await click(button('Watch', dialog()!))
check('Watch adds you back', watchers() === 1)

// Reactions: one each, the other one switches, the same again takes it back
const firstComment = () => dialog()!.querySelector<HTMLElement>('[data-comment="c-1"]')!
const pressed = (name: string) => button(name, firstComment())?.getAttribute('aria-pressed') === 'true'
const myReactions = () => table('comment_reactions').filter((r) => r.profile_id === 'p-sara')
check('a comment shows its thumbs up, with how many', !!button('Thumbs up (1)', firstComment()) && !pressed('Thumbs up (1)') &&
  !!button('Thumbs down', firstComment()))
check('…and an older one says its time, not only its day', /15.*2026.*\d:\d\d/.test(firstComment().textContent ?? ''), firstComment().textContent ?? '')
await click(button('Thumbs down', firstComment()))
check('…a thumbs down is yours, lit', lastInsert('comment_reactions')?.kind === 'down' && pressed('Thumbs down (1)') &&
  myReactions().length === 1, JSON.stringify(myReactions()))
await click(button('Thumbs up (1)', firstComment()))
check('…a thumbs up switches it', lastUpdate('comment_reactions')?.values.kind === 'up' && pressed('Thumbs up (2)') &&
  !!button('Thumbs down', firstComment()) && myReactions().length === 1 && myReactions()[0]?.kind === 'up')
await click(button('Thumbs up (2)', firstComment()))
check('…the same again takes it back', myReactions().length === 0 && !!button('Thumbs up (1)', firstComment()) &&
  !pressed('Thumbs up (1)'))
failNext('comment_reactions.insert', { code: '42501', message: 'permission denied' })
await click(button('Thumbs up (1)', firstComment()))
check('…a refused reaction says so and changes nothing', !!firstComment().querySelector('.MuiAlert-root') && myReactions().length === 0)

// Comments, with a mention
await click(button('Add a comment…', dialog()!))
await write('Comment', `<p>Over to <span data-type="mention" data-id="p-amna" data-label="Amna Khan">@Amna Khan</span></p>`, dialog()!)
await click(button('Save', dialog()!))
const comment = lastInsert('comments')
check('a comment is saved with its mention', comment?.issue_id === 'i-web-2' && String(comment.body).includes('data-id="p-amna"'), JSON.stringify(comment))
check('…sanitised: only the mention keeps its data attributes', !String(comment?.body).includes('<script'))
check('…and shows at once', dialog()?.textContent?.includes('Over to @Amna Khan'))

// A comment with a table and a file
await click(button('Add a comment…', dialog()!))
const editor = dialog()!.querySelector('.ProseMirror[aria-label="Comment"]') as HTMLElement & { editor: { getHTML(): string } }
await click(button('Insert table', dialog()!))
check('the table button puts a table with a header row in the comment',
  /<table.*<th.*<td/.test(editor.editor.getHTML()), editor.editor.getHTML())
await click(button('Table options', dialog()!))
await click(menuItem('Add row below'))
check('…and its menu adds rows', editor.editor.getHTML().match(/<tr>/g)?.length === 4, editor.editor.getHTML())
await write('Comment', '<p>Sizes</p><table><tbody><tr><th><p>Size</p></th><th><p>Px</p></th></tr><tr><td><p>Hero</p></td><td><p>1600</p></td></tr></tbody></table>', dialog()!)
await pickFile(new File(['png'], 'hero-sizes.png', { type: 'image/png' }), 'Attach files to the comment', dialog()!)
check('a picked file waits with the comment', dialog()?.textContent?.includes('hero-sizes.png') &&
  !captured.storage.some((s) => s.op === 'upload'))
await click(button('Save', dialog()!))
await settle(100)
const tableComment = lastInsert('comments')
check('the comment is saved with its table', /<table>.*<th><p>Size<\/p><\/th>.*<td><p>1600<\/p><\/td>/.test(String(tableComment?.body)),
  String(tableComment?.body))
const commentUpload = captured.storage.find((s) => s.op === 'upload')
const commentFile = table('attachments').find((a) => a.file_name === 'hero-sizes.png')
const savedComment = table('comments').find((c) => String(c.body).includes('Size'))
check('…then its file is stored under the issue', commentUpload?.bucket === 'attachments' &&
  !!commentUpload?.path.startsWith('i-web-2/') && commentUpload.path.endsWith('/hero-sizes.png'), JSON.stringify(commentUpload))
check('…and recorded with the comment', !!savedComment && commentFile?.comment_id === savedComment.id &&
  commentFile?.storage_path === commentUpload?.path && commentFile?.size_bytes === 3, JSON.stringify(commentFile))
const withComment = dialog()?.querySelector('[role="group"][aria-label="Files with this comment"]')
check('…and shows under the comment', withComment?.textContent?.includes('hero-sizes.png') &&
  [...dialog()!.querySelectorAll('table th')].some((th) => th.textContent?.includes('Size')))
check('…as well as with the issue’s attachments', dialog()?.textContent?.includes('in a comment'))

// Editing and deleting: yours, for 15 minutes
const item = (id: unknown) => dialog()!.querySelector<HTMLElement>(`[data-comment="${id}"]`)!
check('your new comment can be edited and deleted', !!button('Edit', item(savedComment!.id)) && !!button('Delete', item(savedComment!.id)))
check('…an old one can’t, by a member', !button('Edit', firstComment()) && !button('Delete', firstComment()))
await click(button('Edit', item(savedComment!.id)))
await write('Edit comment', '<p>Sizes, too late</p>', dialog()!)
savedComment!.created_at = new Date(Date.now() - 15 * 60_000).toISOString()
await click(button('Save', item(savedComment!.id)))
check('…an edit begun in time but saved after it is refused, and says why',
  await waitFor(() => !!item(savedComment!.id).textContent?.includes('Only an admin can edit a comment after 15 minutes')) &&
  String(table('comments').find((c) => c.id === savedComment!.id)?.body).includes('1600'))
await click(button('Cancel', item(savedComment!.id)))

// Replies: one level, under their comment
const thread = () => firstComment().parentElement!.querySelector<HTMLElement>('[role="group"][aria-label="Replies"]')
await click(button('Reply', firstComment()))
await write('Reply', '<p>Which one?</p>', thread()!)
await click(button('Save', thread()!))
const reply = lastInsert('comments')
check('a reply is saved under its comment, however old that is', reply?.parent_id === 'c-1' && reply.issue_id === 'i-web-2', JSON.stringify(reply))
check('…and shows there, its box closed', await waitFor(() => !!thread()?.textContent?.includes('Which one?') && !button('Save', thread()!)))
await click(button('Reply', thread()!))
await write('Reply', '<p>The sunset</p>', thread()!)
await click(button('Save', thread()!))
check('replying to a reply adds to the same thread', lastInsert('comments')?.parent_id === 'c-1' &&
  await waitFor(() => [...thread()!.querySelectorAll('[data-comment]')].map((c) => c.textContent?.match(/Which one\?|The sunset/)?.[0]).join() === 'Which one?,The sunset'))

// Deleting a comment keeps its replies
const mention = table('comments').find((c) => String(c.body).includes('Over to'))!
await click(button('Reply', item(mention.id)))
await write('Reply', '<p>On it</p>', item(mention.id).parentElement!)
await click(button('Save', item(mention.id).parentElement!))
await waitFor(() => !!item(mention.id).parentElement!.textContent?.includes('On it'))
await click(button('Delete', item(mention.id)))
check('deleting a comment says its replies stay', dialog()?.textContent?.includes('Its replies stay'))
await click(button('Delete', dialog()!))
const kept = table('comments').find((c) => String(c.body).includes('On it'))
check('…and they do, as comments', await waitFor(() => !item(mention.id) && !!item(kept?.id)) && kept?.parent_id === null &&
  !item(kept?.id).closest('[aria-label="Replies"]'))

// Sub-tasks
await click(button('Add', [...dialog()!.querySelectorAll('h2')].find((h) => h.textContent?.startsWith('Sub-tasks'))!.closest('div')!.parentElement!))
await typeInto('New sub-task', 'Alt text', dialog()!)
await submit(labelled('New sub-task', dialog()!))
const sub = lastInsert('issues')
check('a sub-task is created under the issue', sub?.parent_id === 'i-web-2' && sub.type_id === 't-sub' && sub.title === 'Alt text', JSON.stringify(sub))
check('…and listed', dialog()?.textContent?.includes('Alt text'))

// Attachments: stored in the bucket, then a row names them
await pickFile(new File(['png'], 'mock (1).png', { type: 'image/png' }), 'Attach files to the issue')
await settle(100)
const upload = captured.storage.filter((s) => s.op === 'upload').at(-1)
const mockFile = table('attachments').find((a) => a.file_name === 'mock (1).png')
check('a file is stored under its issue, with a safe name', !!upload?.path.startsWith('i-web-2/') && upload.path.endsWith('/mock_1_.png'),
  JSON.stringify(upload))
check('…recorded with its own name, on the issue, with no comment', mockFile?.issue_id === 'i-web-2' && mockFile.comment_id === null &&
  mockFile.storage_path === upload?.path, JSON.stringify(mockFile))
check('…and listed', dialog()?.textContent?.includes('mock (1).png'))

failNext('storage.upload', { message: 'The object exceeded the maximum allowed size' })
await pickFile(new File(['x'], 'big.mov', { type: 'video/quicktime' }), 'Attach files to the issue')
check('storage’s refusal is shown', await waitFor(() => !!dialog()?.textContent?.includes('big.mov: The object exceeded the maximum allowed size')))
check('…and nothing is recorded', !table('attachments').some((a) => a.file_name === 'big.mov'))

failNext('attachments.insert', { code: '42501', message: 'denied' })
await pickFile(new File(['x'], 'denied.txt', { type: 'text/plain' }), 'Attach files to the issue')
await settle(100)
const deniedPath = captured.storage.filter((s) => s.op === 'upload').at(-1)?.path
check('a file the database refuses is removed from storage again',
  captured.storage.some((s) => s.op === 'remove' && s.path === deniedPath) && !table('attachments').some((a) => a.file_name === 'denied.txt'))

// The viewer: images, text, CSV and PDF are shown; anything can be downloaded
await pickFile(new File(['a,b\n"1,5",2'], 'rows.csv', { type: 'text/plain' }), 'Attach files to the issue')
await pickFile(new File(['# Notes'], 'notes.md', { type: 'application/octet-stream' }), 'Attach files to the issue')
await pickFile(new File(['%PDF'], 'spec.pdf', { type: 'application/pdf' }), 'Attach files to the issue')
await pickFile(new File(['zip'], 'all.zip', { type: 'application/zip' }), 'Attach files to the issue')
await waitFor(() => !!dialog()?.textContent?.includes('all.zip'))
const preview = (kind: string) => document.querySelector<HTMLElement>(`[data-preview="${kind}"]`)
await click(button('mock (1).png', dialog()!))
check('an image opens in the viewer', await waitFor(() => preview('image')?.getAttribute('src') === 'blob:mock') && dialog()?.getAttribute('aria-label') === 'mock (1).png')
check('…with a download', !!button('Download', dialog()!))
await click(button('Next file', dialog()!))
check('the arrows go to the next file: a CSV as a table', await waitFor(() => preview('csv')?.querySelectorAll('td').length === 2) && preview('csv')?.querySelector('td')?.textContent === '1,5',
  preview('csv')?.innerHTML)
await click(button('Next file', dialog()!))
check('…Markdown as text', await waitFor(() => preview('text')?.textContent === '# Notes'))
await click(button('Next file', dialog()!))
check('…a PDF in the browser’s viewer', await waitFor(() => preview('pdf')?.tagName === 'IFRAME'))
await click(button('Next file', dialog()!))
check('…anything else has no preview, only a download', await waitFor(() => !!preview('none')?.textContent?.includes('No preview')) && !!button('Download', preview('none')!))
let downloaded = ''
const anchorClick = window.HTMLAnchorElement.prototype.click
window.HTMLAnchorElement.prototype.click = function () { downloaded = this.download }
await click(button('Download', preview('none')!))
check('…which saves it under its own name', await waitFor(() => downloaded === 'all.zip'), downloaded)
window.HTMLAnchorElement.prototype.click = anchorClick
dialog()!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
// The viewer empties a moment before its dialog goes: wait for the dialog.
check('Esc closes the viewer, not the issue', await waitFor(() => !preview('none') && document.querySelectorAll('[role="dialog"]').length === 1) &&
  !!dialog()?.textContent?.includes('all.zip'))

// Removing one: the row, then its stored file
await click(button('Remove mock (1).png', dialog()!))
await click(button('Remove', [...document.querySelectorAll('[role="dialog"]')].at(-1) as HTMLElement))
await settle(100)
check('removing a file deletes its row', !table('attachments').some((a) => a.file_name === 'mock (1).png'))
check('…then its stored file', captured.storage.some((s) => s.op === 'remove' && s.path === upload?.path))
await waitFor(() => document.querySelectorAll('[role="dialog"]').length === 1)

// Docs: link an existing one
await click(button('Add doc', dialog()!))
await click(button('Link existing', dialog()!))
await type('Link', 'https://docs.google.com/document/d/abc123/edit')
await type('Title', 'Hero spec')
await click(button('Link', dialog()!))
const doc = lastInsert('documents')
check('a Google Doc is linked to the issue', doc?.issue_id === 'i-web-2' && doc.project_id === 'pr-web' && doc.doc_type === 'document' &&
  doc.title === 'Hero spec', JSON.stringify(doc))

await waitFor(() => document.querySelectorAll('[role="dialog"]').length === 1)
await click(button('Link existing', dialog()!))
await type('Link', 'https://evil.example/doc')
await type('Title', 'Nope')
await click(button('Link', dialog()!))
check('…but only Google links', dialog()?.textContent?.includes('Paste a link to a Google Doc'))

// An issue with nothing yet: every section folds away, todos included.
await mountApp('/projects/WEB/issues?issue=WEB-6')
await settleLazy()
check('an issue with nothing yet is the title, a row of buttons, the description and comments',
  await waitFor(() => quick() === 'Add sub-task,Link issue,Add test cases,Attach,Add link,Add doc,Add todo'), quick())
check('…its test cases folded away too', !dialog()?.querySelector('table[role="grid"]'))
check('…its empty todos folded away too', !!labelled('New todo', dialog()!)?.closest('[hidden]'))
await click(button('Add todo', dialog()!))
check('…Add todo opens them, the bar focused', !labelled('New todo', dialog()!)?.closest('[hidden]') && document.activeElement === labelled('New todo', dialog()!))
await click(button('Add sub-task', dialog()!))
check('…Add sub-task opens the sub-task form', !!labelled('New sub-task', dialog()!) && document.activeElement === labelled('New sub-task', dialog()!))

// ---------------- closing the dialog ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
const container = dialog()!.closest('.MuiDialog-container')!
container.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }))
await click(container)
check('a click outside the dialog closes it', await waitFor(() => !location.search.includes('issue=')), location.search)
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
dialog()!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
check('…and so does Esc', await waitFor(() => !location.search.includes('issue=')), location.search)

// ---------------- a dialog or a side panel ----------------
// Each person picks, from the issue, how issues open on a wide screen; it is
// kept on their profile. The side panel leaves the page usable.
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
check('an issue opens as a dialog at first', !!dialog()?.closest('.MuiDialog-root') && !!document.querySelector('.MuiBackdrop-root'))
const dimmed = (el: Element | null) => !!el && getComputedStyle(el).backgroundColor.replace(/\s/g, '') === 'rgba(0,0,0,0.12)'
check('…the page behind lightly tinted', dimmed(document.querySelector('.MuiDialog-root > .MuiBackdrop-root')))
await click(button('How issues open', dialog()!))
check('…the issue offers a dialog or a side panel', !!menuItem('Dialog') && !!menuItem('Side panel'))
await click(menuItem('Side panel'))
check('…choosing saves it on your profile', lastUpdate('profiles')?.values.issue_view === 'drawer' &&
  JSON.stringify(lastUpdate('profiles')?.filters) === '[["id","eq","p-sara"]]', JSON.stringify(lastUpdate('profiles')))
check('…and it moves to a side panel, the page still usable', await waitFor(() => !!dialog()?.classList.contains('MuiDrawer-paper')) &&
  !document.querySelector('.MuiDialog-root') && !document.querySelector('.MuiBackdrop-root') && text().includes('Fix the footer links'))
const veil = () => document.querySelector('[data-issue-veil]')
check('…behind the same tint, which clicks go through', dimmed(veil()) && getComputedStyle(veil()!).pointerEvents === 'none')
await settleLazy()
check('…on a desktop two columns, as in the dialog', !dialog()?.querySelector('[data-issue-bar]') &&
  !dialog()?.querySelector('[data-activity]') && !!dialog()?.querySelector('[data-issue-main]') && !!field('Status', dialog()!))
const scrolls = (el: Element | null | undefined) => !!el && getComputedStyle(el).overflowY === 'auto'
check('…each scrolling on its own, under a bar outside both', scrolls(dialog()?.querySelector('[data-issue-main]')) &&
  scrolls(dialog()?.querySelector('[data-issue-fields]')) && !!dialog()?.querySelector('[data-issue-fields]')?.contains(field('Status', dialog()!)) &&
  !!dialog()?.querySelector('[data-issue-header] [aria-label="Close"]') && !dialog()?.querySelector('[data-issue-header]')?.closest('[data-issue-main]'))
check('…keeping "open as a page"', !!dialog()?.querySelector('[aria-label="Open as a page"]'))
setScreen({ width: 1024 })
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
check('…on a tablet one column, the activity pinned at its foot', !!dialog()?.classList.contains('MuiDrawer-paper') &&
  !!dialog()?.querySelector('[data-issue-bar]') && dialog()?.querySelector<HTMLElement>('[data-activity]')?.dataset.activity === 'closed' &&
  !dialog()?.querySelector('[data-issue-main]'))
setScreen({ width: 1280 })
await mountApp('/projects/WEB/issues?issue=WEB-3')
await settleLazy()
check('the next issue opens in the side panel too', !!dialog()?.classList.contains('MuiDrawer-paper') && !!dialog()?.textContent?.includes('WEB-3'))
// As a browser does it: a select opens on the press, so the release is on
// its menu's backdrop and the click goes to what the two share, the body.
const press = (el: Element | null | undefined) => el?.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
press(field('Priority', dialog()!)?.querySelector('[role="combobox"]'))
document.body.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await settle()
check('…opening a dropdown in it doesn’t close it', options().length > 0 && !(await waitFor(() => !location.search.includes('issue='), 400)), location.search)
await click(options().find((o) => o.textContent?.trim() === 'Low'))
check('…nor does choosing from it', !(await waitFor(() => !location.search.includes('issue='), 400)) && lastUpdate('issues')?.values.priority === 'low', location.search)
await click(document.querySelector('a[href*="issue=WEB-2"]'))
check('…another issue clicked on the page takes its place', await waitFor(() => location.search.includes('issue=WEB-2') &&
  !!dialog()?.classList.contains('MuiDrawer-paper')) && (await settle(), location.search.includes('issue=WEB-2')), location.search)
// The address changes before the panel does; a click in between is the last issue's.
await waitFor(() => dialog()?.getAttribute('aria-label') === 'WEB-2')
await settleLazy()
press(document.querySelector('main'))
await click(document.querySelector('h1:not([role="dialog"] h1)') ?? document.querySelector('main'))
check('…a click anywhere else closes it', await waitFor(() => !location.search.includes('issue=')), location.search)
await mountApp('/projects/WEB/issues?issue=WEB-3')
await settleLazy()
document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
check('…and so does Esc, wherever the focus is', await waitFor(() => !location.search.includes('issue=')), location.search)
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
await click(button('How issues open', dialog()!))
await click(menuItem('Dialog'))
check('…and the dialog can be chosen back', lastUpdate('profiles')?.values.issue_view === 'modal' &&
  await waitFor(() => !!dialog()?.closest('.MuiDialog-root')) && !veil())
setScreen({ width: 1024 })
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
const tabletOrder = [field('Status', dialog()!), [...dialog()!.querySelectorAll('h2')].find((h) => h.textContent === 'Description'),
  field('Owner', dialog()!), dialog()!.querySelector('[role="tab"]')]
check('the dialog on a tablet is one column too: status, description, fields, then comments in place',
  !dialog()?.querySelector('[data-issue-main]') && !dialog()?.querySelector('[data-activity]') &&
  tabletOrder.every((el, k) => el && (k === 0 || tabletOrder[k - 1]!.compareDocumentPosition(el) & window.Node.DOCUMENT_POSITION_FOLLOWING)),
  tabletOrder.map((el) => (el ? 'ok' : 'missing')).join(' '))
setScreen({ width: 1280 })

// ---------------- an unsaved description is kept ----------------
// Typed and left without saving, it stays in this browser: editing again picks
// it up; Save or Cancel drops it.
reset()
signInAs(PEOPLE.member)
window.localStorage.clear()
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
const draftStored = () => window.localStorage.getItem('el-work:draft:p-sara:issue-description:i-web-2')
const openDescription = () => click([...dialog()!.querySelectorAll('p')].find((p) => p.textContent === 'Add a description…'))
await openDescription()
check('…under its one heading, not labelled again', ![...dialog()!.querySelectorAll('.MuiFormLabel-root')].some((l) => l.textContent === 'Description') &&
  !!dialog()!.querySelector('.ProseMirror[aria-label="Description"]'))
await write('Description', '<p>Half a thought</p>', dialog()!)
check('a description being typed is kept in the browser', draftStored() === '<p>Half a thought</p>', String(draftStored()))
// With its key code, as a browser sends it: the editor itself acts on that.
const pressEsc = (el: Element) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }))
pressEsc(dialog()!.querySelector('.ProseMirror[aria-label="Description"]')!)
check('Esc leaves the description, not the issue', await waitFor(() => !dialog()?.querySelector('.ProseMirror[aria-label="Description"]')) &&
  !!dialog()?.querySelector('[data-draft]') && draftStored() === '<p>Half a thought</p>')
await settle(100)
pressEsc(document.activeElement!)
await waitFor(() => !dialog())
check('…the next Esc closes the issue', !dialog())
check('…closing without saving sends nothing', !captured.updates.some((u) => u.table === 'issues'))
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
check('…opened again, the issue says there is an unsaved draft', !!dialog()?.querySelector('[data-draft]'))
await click([...dialog()!.querySelectorAll('p')].find((p) => p.textContent === 'Add a description…'))
check('…and editing picks it up', dialog()!.querySelector('.ProseMirror[aria-label="Description"]')?.textContent === 'Half a thought')
await click(button('Cancel', dialog()!))
check('…Cancel drops it', draftStored() === null && !dialog()?.querySelector('[data-draft]') && !captured.updates.some((u) => u.table === 'issues'))
await openDescription()
await write('Description', '<p>The whole thought</p>', dialog()!)
await click(button('Save', dialog()!))
check('…Save saves it and drops the draft', await waitFor(() => lastUpdate('issues')?.values.description === '<p>The whole thought</p>') &&
  draftStored() === null && !dialog()?.querySelector('[data-draft]'), JSON.stringify(lastUpdate('issues')))
window.localStorage.clear()

// ---------------- what a viewer can't do ----------------
reset()
signInAs(PEOPLE.viewer)
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
check('a viewer sees the issue read-only', !!dialog() && labelled<HTMLInputElement>('Status', dialog()!) === null &&
  !!dialog()!.querySelector('.MuiInputBase-root.Mui-disabled'))
check('…can comment', !!button('Add a comment…', dialog()!))
check('…and react to one', !!button('Thumbs up (1)', dialog()!) && !button('Thumbs up (1)', dialog()!)?.hasAttribute('disabled'))
check('…but not attach or add docs', !button('Attach', dialog()!) && !button('Link existing', dialog()!) && !button('Add doc', dialog()!) &&
  !button('Link issue', dialog()!))
await click(button('Add a comment…', dialog()!))
check('…not even to a comment', !button('Attach files', dialog()!) && !!button('Insert table', dialog()!))
check('…nor delete it', !button('More actions', dialog()!))

// ---------------- deleting ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/issues?issue=WEB-6')
await settleLazy()
await click(button('More actions', dialog()!))
await click(menuItem('Delete issue'))
await click(button('Delete', dialog()!))
check('a project admin deletes an issue', captured.deletes.some((d) => d.table === 'issues' && JSON.stringify(d.filters) === '[["id","eq","i-web-6"]]'))
check('…and the dialog closes', await waitFor(() => !location.search.includes('issue=')), location.search)

// ---------------- many comments: the latest few, then more ----------------
reset()
signInAs(PEOPLE.member)
table('comments').length = 0
for (let n = 1; n <= 17; n++) {
  table('comments').push({ id: `m-${n}`, issue_id: 'i-web-2', author_id: 'p-amna', body: `<p>Note ${n}</p>`, parent_id: null, edited_at: null,
    created_at: new Date(Date.UTC(2026, 9, 1, n)).toISOString() })
}
table('comments').push({ id: 'm-r', issue_id: 'i-web-2', author_id: 'p-amna', body: '<p>A reply</p>', parent_id: 'm-16', edited_at: null,
  created_at: new Date(Date.UTC(2026, 9, 2)).toISOString() })
await mountApp('/browse/WEB-2')
await settleLazy()
const shownComments = () => [...document.querySelectorAll<HTMLElement>('[data-comment]')].map((c) => c.dataset.comment).join()
check('an issue shows its five latest comments, replies not counted', shownComments() === 'm-17,m-16,m-r,m-15,m-14,m-13', shownComments())
await click(button('Show more comments'))
check('…Show more comments brings ten older ones', shownComments().endsWith('m-4,m-3') && !!button('Show more comments'), shownComments())
await click(button('Show more comments'))
check('…then the rest, and the button goes', shownComments().endsWith('m-2,m-1') && !text().includes('Show more comments'), shownComments())

// ---------------- long text is cut, with a button for the rest ----------------
reset()
signInAs(PEOPLE.member)
table('issues').find((i) => i.key === 'WEB-2')!.description = '<p>A long story</p>'
// jsdom has no layout: the texts under test measure as long ones.
const measured = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, 'offsetHeight')!
Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', {
  configurable: true,
  get(this: HTMLElement) { return this.hasAttribute('data-long-text') ? 1000 : 0 },
})
await mountApp('/browse/WEB-2')
await settleLazy()
const descriptionEditor = () => document.querySelector('.ProseMirror[aria-label="Description"]')
const cutTexts = () => document.querySelectorAll('[data-cut]').length
check('a long description and a long comment are cut', cutTexts() === 2 && !!button('Show full description') && !!button('Show full comment'))
await click(button('Show full description'))
check('…the button shows all of the description, still to read', cutTexts() === 1 && !descriptionEditor() && !!button('Show less'))
await click(button('Show less'))
check('…and folds it again', cutTexts() === 2 && !descriptionEditor())
await click(button('Show full comment'))
check('…a comment the same', cutTexts() === 1 && !!button('Show full description') && !button('Show full comment'))
await click([...document.querySelectorAll('p')].find((p) => p.textContent === 'A long story'))
check('…clicking the cut description edits it', await waitFor(() => descriptionEditor()?.textContent === 'A long story'))
Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', measured)
await mountApp('/browse/WEB-2')
await settleLazy()
check('short ones have no button', cutTexts() === 0 && !text().includes('Show full'))

// ---------------- the Status field is the status's colour; opening stays at the top ----------------
reset()
signInAs(PEOPLE.member)
const pulled: string[] = []
const scrollInto = window.Element.prototype.scrollIntoView
window.Element.prototype.scrollIntoView = function (this: Element) { pulled.push(this.tagName) }
await mountApp('/browse/WEB-2')
await settleLazy()
const statusBox = () => field('Status')?.querySelector('.MuiOutlinedInput-root')
const statusFill = () => statusBox() && getComputedStyle(statusBox()!).backgroundColor.replace(/\s/g, '')
check('the whole Status field is the colour of its status', statusFill() === 'rgb(233,242,255)' && statusBox()?.querySelector('[role="combobox"]')?.textContent === 'In Progress',
  `${statusFill()} ${statusBox()?.textContent}`)
check('the test sheet doesn’t pull the issue down to itself', !!document.querySelector('td[data-r="0"]') && pulled.length === 0, pulled.join())
window.Element.prototype.scrollIntoView = scrollInto

// ---------------- labels: suggested, or made by typing ----------------
reset()
signInAs(PEOPLE.member)
for (const name of ['seo', 'front-office', 'upfront']) table('project_labels').push({ project_id: 'pr-web', name })
table('project_labels').push({ project_id: 'pr-ops', name: 'front-desk' })
await mountApp('/browse/WEB-2')
await settleLazy()
const labelsInput = () => field('Labels')!.querySelector<HTMLInputElement>('input')!
const labelKey = async (key: string) => {
  labelsInput().dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }))
  await settle()
}
const offeredLabels = () => options().map((o) => o.textContent).join()
check('a label has a cross of its own, and there is none for them all', !!field('Labels')?.querySelector('.MuiChip-deleteIcon') &&
  !field('Labels')?.querySelector('.MuiAutocomplete-clearIndicator'))
const labelReads = () => captured.reads.filter((t) => t === 'project_labels').length
await click(labelsInput())
await labelKey('ArrowDown')
check('no labels are read or shown before something is typed', labelReads() === 0 && options().length === 0, offeredLabels())
await type('Labels', 'Front')
check('the project’s labels are suggested as you type, then the typed one to create',
  await waitFor(() => offeredLabels() === 'front-office,upfront,Create “front”'), offeredLabels())
await labelKey('Enter')
check('…Enter takes the first', JSON.stringify(lastUpdate('issues')?.values) === '{"labels":["frontend","front-office"]}', JSON.stringify(lastUpdate('issues')))
await type('Labels', 'Go Live')
check('a label nobody has used is offered as it will be stored', offeredLabels() === 'Create “go-live”', offeredLabels())
check('…the labels having been read once', labelReads() === 1, String(labelReads()))
await labelKey('Enter')
check('…and made by saving it on the issue', JSON.stringify(lastUpdate('issues')?.values) === '{"labels":["frontend","front-office","go-live"]}' &&
  await waitFor(() => !!field('Labels')?.textContent?.includes('go-live')), JSON.stringify(lastUpdate('issues')))

// ---------------- a custom field: saved once left, and in the history ----------------
reset()
signInAs(PEOPLE.member)
table('fields').push({ id: 'f-customer', project_id: 'pr-web', name: 'Customer', kind: 'text', options: [], issue_type_ids: null, required: false, position: 0 })
table('issue_events').push({ id: 'e-cf', issue_id: 'i-web-2', project_id: 'pr-web', actor_id: 'p-amna', field: 'custom:Go live', from_value: null,
  to_value: '2026-10-21', from_id: null, to_id: null, created_at: new Date(Date.UTC(2026, 9, 20)).toISOString() })
await mountApp('/browse/WEB-2')
await settleLazy()
check('the reporter is the last field, after the custom ones',
  [...document.querySelectorAll('[data-issue-fields] .MuiFormLabel-root')].at(-1)?.textContent === 'Reporter' && !!field('Customer'))
const customer = () => field('Customer')?.querySelector<HTMLTextAreaElement>('textarea')
const customSaves = () => captured.updates.filter((u) => u.table === 'issues' && 'custom' in u.values)
await type('Customer', 'Ac')
await type('Customer', 'Acme')
check('typing in a custom field saves nothing yet', customSaves().length === 0 && customer()?.value === 'Acme', JSON.stringify(customSaves()))
customer()?.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }))
check('…leaving it saves it, once', await waitFor(() => customSaves().length === 1) &&
  JSON.stringify(customSaves()[0].values.custom) === '{"f-customer":"Acme"}', JSON.stringify(customSaves()))
await settle()
customer()?.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }))
await settle()
check('…and not again when nothing changed', customSaves().length === 1 && customer()?.value === 'Acme')
await click([...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === 'History'))
check('its history names a custom field, its date in words', text().includes('changed Go live') && !text().includes('custom:') && !text().includes('2026-10-21'))

// ---------------- the issue as a page ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/browse/WEB-2')
await settleLazy()
const pageTitle = [...document.querySelectorAll('h1')].find((h) => h.textContent === 'Hero banner')
check('an issue opens as its own page', !!pageTitle && !dialog())
check('…as the page itself, not in a card', !!pageTitle && !pageTitle.closest('.MuiPaper-root'))

// ---------------- a key nobody can see ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/browse/WEB-99')
await settleLazy()
check('an unknown key says so', text().includes("WEB-99 doesn't exist, or you don't have access"))

// ---------------- the issue view on a phone ----------------
// The dialog is full screen already: no "open as a page"; the key and the
// actions share the pinned top bar, the project and the epic sit beneath, then
// one column in reading order: title, quick adds, status, description, the
// other fields. Comments and history are tabs pinned to the foot that slide up
// over the issue.
reset()
signInAs(PEOPLE.member)
setScreen({ width: 390 })
await mountApp('/projects/WEB/issues?issue=WEB-2')
await settleLazy()
const phoneDialog = dialog()!
const topRow = phoneDialog.querySelector<HTMLElement>('[data-issue-bar]')
check('on a phone the issue has no "open as a page"', !phoneDialog.querySelector('[aria-label="Open as a page"]'))
check('…nor a choice of how issues open: always full screen', !phoneDialog.querySelector('[aria-label="How issues open"]'))
check('…the key shares the top row with the actions', !!topRow?.textContent?.includes('WEB-2') && !topRow?.textContent?.includes('Website') &&
  !!topRow?.querySelector('[aria-label="Close"]') && !!topRow?.querySelector('[aria-label="Watch"], [aria-label="Stop watching"]'),
  topRow?.textContent ?? 'no top row')
const trail = phoneDialog.querySelector('nav')
check('…the project and the epic are the row beneath', !!trail?.textContent?.includes('Website') && !!trail?.textContent?.includes('WEB-1') &&
  !trail?.textContent?.includes('WEB-2'), trail?.textContent ?? 'no trail')
const inOrder = [
  topRow,
  phoneDialog.querySelector('h1'),
  phoneDialog.querySelector('[role="toolbar"][aria-label="Add to this issue"]'),
  field('Status', phoneDialog),
  [...phoneDialog.querySelectorAll('h2')].find((h) => h.textContent === 'Description'),
  field('Owner', phoneDialog),
  field('Reporter', phoneDialog),
]
check('…then title, quick adds, status, description and the other fields, in that order',
  inOrder.every((el, k) => el && (k === 0 || inOrder[k - 1]!.compareDocumentPosition(el) & window.Node.DOCUMENT_POSITION_FOLLOWING)),
  inOrder.map((el) => (el ? 'ok' : 'missing')).join(' '))
const sheet = () => phoneDialog.querySelector<HTMLElement>('[data-activity]')!
const sheetBody = () => sheet().querySelector<HTMLElement>('[data-activity-body]')!
check('…comments and history are tabs pinned at the foot, folded', sheet()?.dataset.activity === 'closed' &&
  !!sheetBody().hasAttribute('inert') && !!button('Comments (1)', sheet()) && !!button('History', sheet()))
await click(button('Comments (1)', sheet()))
check('…a tab slides them up over the issue', sheet().dataset.activity === 'open' && !sheetBody().hasAttribute('inert') &&
  sheetBody().textContent!.includes('Use the new photo'))
await click(button('History', sheet()))
check('…the other tab switches, still open', sheet().dataset.activity === 'open' && !sheetBody().textContent!.includes('Use the new photo'))
await click(button('History', sheet()))
check('…the open tab folds them away again', sheet().dataset.activity === 'closed')
check('…with no button of their own while folded', !button('Hide activity', sheet()) && !button('Show activity', sheet()))
await click(button('History', sheet()))
await click(button('Hide activity', sheet()))
check('…once open, a floating button folds them', sheet().dataset.activity === 'closed' && !button('Hide activity', sheet()))
await click(button('History', sheet()))
sheet().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
await settle()
check('…and Esc folds them, leaving the issue open', sheet().dataset.activity === 'closed' && !!dialog())
setScreen({ width: 1280 })

done()
