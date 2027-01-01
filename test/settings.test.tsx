// Settings: a project's details, people, workflow, board columns, fields and Chat space;
// the workspace admin's people, issue types and workspace settings; and
// creating a project.
import { setupDom, reporter, text, button, click, dialog, type, choose, chooseLabelled, checkbox, labelled, freezeToday, waitFor, dragRow } from './setup'
setupDom()

const { mountApp, location } = await import('./app')
const { reset, signInAs, captured, failNext, table, PEOPLE, TODAY } = await import('./mockSupabase')

const { check, done } = reporter()
freezeToday(TODAY)

const lastInsert = (t: string) => captured.inserts.filter((i) => i.table === t).at(-1)?.rows[0]
const lastUpdate = (t: string) => captured.updates.filter((u) => u.table === t).at(-1)

// ---------------- details ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/settings')
check('settings open on the details', !!labelled('Name') || text().includes('Keys never change'))
await type('Name', 'Website 2.0')
await choose('Access', 'Open to the workspace')
await click(button('Colour #e2483d'))
await click(button('Save'))
const upd = lastUpdate('projects')
check('details save to the project', upd?.values.name === 'Website 2.0' && upd.values.visibility === 'open' && upd.values.color === '#e2483d' &&
  JSON.stringify(upd.filters) === '[["id","eq","pr-web"]]', JSON.stringify(upd))
check('…never the key', !('key' in (upd?.values ?? {})))

// ---------------- people ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/settings?tab=people')
check('the project’s people are listed with their roles', text().includes('Omar Farooq') && text().includes('Sara Iqbal'))
const addInput = document.querySelector<HTMLInputElement>('input[placeholder="Choose someone"]')!
addInput.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
addInput.focus()
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(addInput, 'Hina')
addInput.dispatchEvent(new Event('input', { bubbles: true }))
await waitFor(() => document.querySelectorAll('[role="option"]').length > 0)
await click([...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes('Hina Raza')))
await choose('Role', 'Viewer')
await click(button('Add'))
const member = lastInsert('project_members')
check('a person is added with a role', member?.project_id === 'pr-web' && member.profile_id === 'p-hina' && member.role === 'viewer', JSON.stringify(member))

await chooseLabelled('Role of Omar Farooq', 'Member')
const roleUpd = lastUpdate('project_members')
check('a role is changed in place', roleUpd?.values.role === 'member' &&
  JSON.stringify(roleUpd.filters) === '[["project_id","eq","pr-web"],["profile_id","eq","p-omar"]]', JSON.stringify(roleUpd))
await click(button('Remove Omar Farooq'))
check('…and someone removed', captured.deletes.some((d) => d.table === 'project_members' &&
  JSON.stringify(d.filters) === '[["project_id","eq","pr-web"],["profile_id","eq","p-omar"]]'))

// ---------------- workflow ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/settings?tab=workflow')
check('the workflow lists the statuses in board order', text().indexOf('To Do') < text().indexOf('In Progress') && text().includes('Done'))
await click(button('Add status'))
await type('Name', 'QA')
await click(button('Save', dialog()!))
const st = lastInsert('project_statuses')
check('a status is added with its category, in a new column of its own', st?.name === 'QA' && st.category === 'in_progress' &&
  st.project_id === 'pr-web' && !('column_id' in st), JSON.stringify(st))
check('…which the database makes', table('board_columns').some((c) => c.project_id === 'pr-web' && c.name === 'QA'))
await click(button('Edit QA'))
await choose('Board column', 'In Review', dialog()!)
await click(button('Save', dialog()!))
check('a status can share another\'s column', JSON.stringify(lastUpdate('project_statuses')?.values) ===
  '{"name":"QA","category":"in_progress","column_id":"col-web-review"}', JSON.stringify(lastUpdate('project_statuses')))

await dragRow('In Review', -1)
const reorder = captured.rpcs.find((r) => r.name === 'project_statuses_reorder')
const ids = (reorder?.args?.p_ids ?? []) as string[]
check('reordering sends every status, in the new order', reorder?.args?.p_project === 'pr-web' && ids.length === 5 &&
  JSON.stringify(ids.slice(0, 4)) === '["st-web-todo","st-web-review","st-web-doing","st-web-done"]', JSON.stringify(reorder))

const statusRows = () => [...document.querySelectorAll('[data-reorder-row]')].map((r) => r.getAttribute('data-reorder-row')).slice(0, 4).join()
check('…and the list shows it', await waitFor(() => statusRows() === 'st-web-todo,st-web-review,st-web-doing,st-web-done'), statusRows())
failNext('rpc.project_statuses_reorder', { code: '42501', message: 'no' })
await dragRow('In Review', 1)
check('an order that wasn\'t saved goes back, and says so', await waitFor(() => statusRows() === 'st-web-todo,st-web-review,st-web-doing,st-web-done' &&
  !!document.querySelector('.MuiAlert-root')), statusRows())

failNext('project_statuses.delete', { code: '23503', message: 'update or delete on table "project_statuses" violates foreign key constraint' })
await click(button('Delete In Progress'))
await click(button('Delete', dialog()!))
check('a status still in use can’t go, and it says so', dialog()?.textContent?.includes('It is still in use'))

// ---------------- the workflow's moves ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/settings?tab=workflow')
const allowed = (name: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)
check('a workflow starts open: any status to any other, no grid', await waitFor(() => text().includes('Any status can move to any other')) &&
  !allowed('To Do to Done'))
await click(checkbox('Only allow the moves ticked below'))
check('restricting starts from every move, ticked', !!allowed('To Do to Done')?.checked && !!allowed('Done to To Do')?.checked &&
  !allowed('To Do to To Do'))
await click(allowed('To Do to Done'))
await click(allowed('To Do to In Review'))
for (const from of ['In Progress', 'In Review']) await click(allowed(`Done to ${from}`))
await click(allowed('Done to To Do'))
const noWarning = !text().includes('Nothing leaves')
for (const to of ['Done', 'To Do', 'In Progress']) await click(allowed(`In Review to ${to}`))
check('…and warns of a status nothing leaves that isn\'t done', noWarning && text().includes('Nothing leaves In Review'))
await click(allowed('In Review to Done'))
await click(button('Save moves'))
const wf = captured.rpcs.find((r) => r.name === 'project_workflow_save')
const savedMoves = ((wf?.args?.p_moves ?? []) as { from: string; to: string }[]).map((m) => `${m.from}>${m.to}`).sort().join()
check('saving sends every allowed move at once, and restricts the workflow', wf?.args?.p_project === 'pr-web' && wf.args.p_restricted === true &&
  savedMoves === ['st-web-doing>st-web-done', 'st-web-doing>st-web-review', 'st-web-doing>st-web-todo', 'st-web-review>st-web-done',
    'st-web-todo>st-web-doing'].join(), savedMoves)
check('…and says so', await waitFor(() => text().includes('Saved.')))

// ---------------- the board's columns ----------------
reset()
table('project_statuses').find((s) => s.id === 'st-web-review')!.column_id = null
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/settings?tab=board')
const boardRows = () => [...document.querySelectorAll('[data-board-column]')].map((r) => r.getAttribute('data-board-column')).join()
check('the board\'s columns, left to right, with their WIP limits', await waitFor(() => boardRows() === 'To Do,In Progress,In Review,Done') &&
  text().includes('2'), boardRows())
check('…and the statuses on none', text().includes('Not on the board:'))
await click(button('Move In Review to another column'))
await click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => m.textContent === 'In Progress'))
check('a status is put in a column from its chip', JSON.stringify(lastUpdate('project_statuses')?.values) === '{"column_id":"col-web-doing"}' &&
  JSON.stringify(lastUpdate('project_statuses')?.filters) === '[["id","eq","st-web-review"]]', JSON.stringify(lastUpdate('project_statuses')))
check('…and shows there', await waitFor(() => !!document.querySelector('[data-board-column="In Progress"]')?.textContent?.includes('In Review')))
let blanked = false
const watching = new MutationObserver(() => { blanked ||= !boardRows() })
watching.observe(document.body, { childList: true, subtree: true })
await dragRow('Done', -1)
const colOrder = captured.rpcs.find((r) => r.name === 'board_columns_reorder')
check('reordering sends every column, in the new order', JSON.stringify(colOrder?.args?.p_ids) ===
  '["col-web-todo","col-web-doing","col-web-done","col-web-review"]', JSON.stringify(colOrder))
check('…and the list stays on the page while it saves', await waitFor(() => boardRows() === 'To Do,In Progress,Done,In Review') && !blanked, boardRows())
watching.disconnect()
await click(button('Add column'))
await type('Name', 'Blocked', dialog()!)
await type('WIP limit', '3', dialog()!)
await click(button('Save', dialog()!))
check('a column is added with its limit', JSON.stringify(lastInsert('board_columns')) === '{"name":"Blocked","wip_limit":3,"project_id":"pr-web"}',
  JSON.stringify(lastInsert('board_columns')))

// ---------------- fields ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/settings?tab=fields')
await click(button('Add field'))
await type('Name', 'Browser')
await choose('Kind', 'Choice (one)')
const optInput = dialog()!.querySelector<HTMLInputElement>('input[placeholder="Type an option and press Enter"]')!
for (const o of ['Chrome', 'Safari']) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(optInput, o)
  optInput.dispatchEvent(new Event('input', { bubbles: true }))
  optInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await waitFor(() => dialog()?.textContent?.includes(o))
}
await click(checkbox('Required when creating an issue'))
await click(button('Save', dialog()!))
const f = lastInsert('fields')
check('a choice field is added with its options', f?.name === 'Browser' && f.kind === 'select' &&
  JSON.stringify(f.options) === '["Chrome","Safari"]' && f.required === true && f.issue_type_ids === null, JSON.stringify(f))
check('…and listed', await waitFor(() => text().includes('Choice (one): Chrome, Safari')))
await click(button('Add field'))
await type('Name', 'Device')
await click(button('Save', dialog()!))
await waitFor(() => !!labelled('Reorder Device'))
const fieldIds = () => [...document.querySelectorAll('[data-reorder-row]')].map((r) => r.getAttribute('data-reorder-row'))
const before = fieldIds()
await dragRow('Device', -1)
const fieldOrder = captured.rpcs.find((r) => r.name === 'fields_reorder')
check('fields are put in order by dragging too', before.length > 1 && JSON.stringify(fieldOrder?.args?.p_ids) ===
  JSON.stringify([...before.slice(0, -2), before.at(-1), before.at(-2)]), JSON.stringify([before, fieldOrder]))

// ---------------- data: labels ----------------
reset()
signInAs(PEOPLE.admin)
for (const name of ['old-one', 'sprint-4', 'sprint-5']) table('project_labels').push({ project_id: 'pr-web', name })
await mountApp('/projects/WEB/settings?tab=data')
const unusedLabels = () => [...document.querySelectorAll('[aria-label="Unused labels"] [role="listitem"]')].map((r) => r.textContent).join()
check('Data lists the labels no issue has', await waitFor(() => unusedLabels() === 'old-one,sprint-4,sprint-5'), unusedLabels())
await click(labelled('Delete old-one'))
check('…deleted one at a time', await waitFor(() => unusedLabels() === 'sprint-4,sprint-5'), unusedLabels())
await click(button('Delete all'))
await click(button('Delete', dialog()!))
check('…or all of them, those in use staying', await waitFor(() => text().includes('Every label is in use')) &&
  table('project_labels').map((l) => l.name).join() === 'frontend', JSON.stringify(table('project_labels')))

// ---------------- Google Chat ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/settings?tab=chat')
await type('Webhook URL', 'https://evil.example/hook')
await click(button('Save'))
check('only a Google Chat address is accepted', text().includes('That isn’t a Google Chat webhook address'))
check('…and nothing is sent', !captured.inserts.some((i) => i.table === 'project_integrations'))
await type('Webhook URL', 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t')
await click(checkbox('Someone comments'))
await click(button('Save'))
const chat = lastInsert('project_integrations')
check('the webhook and chosen events are saved for the project', chat?.project_id === 'pr-web' &&
  String(chat.chat_webhook_url).startsWith('https://chat.googleapis.com/') && !(chat.chat_events as string[]).includes('comment_added') &&
  (chat.chat_events as string[]).includes('issue_created'), JSON.stringify(chat))

// ---------------- archive and delete ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/settings?tab=danger')
await click(button('Delete project'))
const keyInput = labelled<HTMLInputElement>('Project key', dialog()!)!
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(keyInput, 'ops')
keyInput.dispatchEvent(new Event('input', { bubbles: true }))
await click(button('Delete for good', dialog()!))
check('deleting needs the key typed', dialog()?.textContent?.includes('Type WEB to confirm.') && !captured.deletes.some((d) => d.table === 'projects'))
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(keyInput, 'web')
keyInput.dispatchEvent(new Event('input', { bubbles: true }))
await click(button('Delete for good', dialog()!))
check('…then it goes', captured.deletes.some((d) => d.table === 'projects' && JSON.stringify(d.filters) === '[["id","eq","pr-web"]]'))
check('…and you land on Work', await waitFor(() => location.pathname === '/work'), location.pathname)

// ---------------- creating a project ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects')
await waitFor(() => button('Create project'))
await click(button('Create project'))
await type('Name', 'Mobile App')
check('a key is suggested from the name', (labelled('Key', dialog()!) as HTMLInputElement | null)?.value === 'MA' ||
  !!dialog()?.querySelector('input[value="MA"]'))
check('a new project starts with every feature off: the board and cycles to turn on here', checkbox('Board')?.checked === false &&
  checkbox('Cycles')?.checked === false)
await click(checkbox('Cycles'))
await click(button('Create', dialog()!))
const create = captured.rpcs.find((r) => r.name === 'project_create')
check('it is created through project_create, with every feature off but what was turned on', create?.args?.p_key === 'MA' &&
  create.args.p_name === 'Mobile App' && JSON.stringify(create.args.p_disabled_features) === '["board","timeline","calendar","releases","docs","development","tests"]' &&
  create.args.p_visibility === 'private', JSON.stringify(create))
check('…and opens on its summary and worklog, with its cycles', await waitFor(() =>
  [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent).join() === 'Summary,Worklog,Cycles,Settings'),
  [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent).join())
check('…and opens', await waitFor(() => location.pathname === '/projects/MA'), location.pathname)

// ---------------- the admin's people ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/admin/people')
check('people are listed, the deactivated hidden', text().includes('Hina Raza') && !text().includes('Zara Ali'))
await click(button('Add person'))
await type('Company email', 'new@gmail.com')
await type('Full name', 'New Person')
await click(button('Save', dialog()!))
check('only company addresses', dialog()?.textContent?.includes('Use their @elevancelabs.com address.'))
await type('Company email', 'New.Person@ElevanceLabs.com')
await click(button('Save', dialog()!))
const prof = lastInsert('profiles')
check('a person is added, email lower-cased', prof?.email === 'new.person@elevancelabs.com' && prof.full_name === 'New Person' && prof.app_role === 'member',
  JSON.stringify(prof))

await click(button('Edit Hina Raza'))
await click(dialog()!.querySelector('input[type="checkbox"]'))
await click(button('Save', dialog()!))
check('someone is deactivated rather than deleted', lastUpdate('profiles')?.values.active === false && !captured.deletes.some((d) => d.table === 'profiles'),
  JSON.stringify(lastUpdate('profiles')))

// ---------------- issue types ----------------
reset()
signInAs(PEOPLE.admin)
table('issue_types').push(
  { id: 't-refactor', name: 'Refactor', level: 'standard', icon: 'spike', color: '#455a64', archived: false },
  { id: 't-spike', name: 'Research', level: 'standard', icon: 'spike', color: '#f79232', archived: false },
)
await mountApp('/admin/issue-types')
const drawn = (name: string) => document.querySelector(`svg[aria-label="${name}"]`)?.innerHTML
check('Refactor, still saved with the beaker, is drawn as code; another type keeps the beaker',
  !!drawn('Refactor') && !!drawn('Research') && drawn('Refactor') !== drawn('Research'), `${drawn('Refactor')}`)
await click(button('Add type'))
await type('Name', 'Spike')
await click(button('Icon spike'))
await click(button('Save', dialog()!))
const t = lastInsert('issue_types')
check('an issue type is added', t?.name === 'Spike' && t.icon === 'spike' && t.level === 'standard', JSON.stringify(t))
await click(button('Edit Task'))
await click(button('Icon code'))
await click(button('Save', dialog()!))
check('…and a type can take the code icon', lastUpdate('issue_types')?.values.icon === 'code', JSON.stringify(lastUpdate('issue_types')))
failNext('issue_types.delete', { code: '23503', message: 'violates foreign key constraint' })
await click(button('Delete Bug'))
await click(button('Delete', dialog()!))
check('a type in use can’t be deleted: archive it instead', dialog()?.textContent?.includes('Issues of this type exist. Archive it instead.'))

// ---------------- the workspace ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/admin/workspace')
await type('Webhook URL', 'https://chat.googleapis.com/v1/spaces/ALL/messages?key=k')
await click(button('Save'))
check('the company space is saved', lastUpdate('workspace_settings')?.values.chat_webhook_url === 'https://chat.googleapis.com/v1/spaces/ALL/messages?key=k')
check('…on the one settings row', JSON.stringify(lastUpdate('workspace_settings')?.filters) === '[["id","eq",true]]')
check('table touched', table('workspace_settings').length === 1)

done()
