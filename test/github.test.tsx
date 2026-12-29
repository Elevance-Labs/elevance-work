// GitHub links: what a webhook delivery says about our issues (the parser the
// `github` Edge Function runs), what it records, and where the app shows it:
// an issue's Development section, a board card's mark, the project's tab.
import { setupDom, reporter, text, button, click, field, freezeToday, settle, typeInto, waitFor } from './setup'
setupDom()

const { issueKeys, parse } = await import('../supabase/functions/github/parse')
const { record } = await import('../supabase/functions/github/record')
const { sortDevLinks, leadingPull, devEntries, devSections } = await import('../src/lib/devLinks')
const { mountApp, location } = await import('./app')
const { reset, signInAs, asService, supabase, captured, failNext, table, PEOPLE, TODAY } = await import('./mockSupabase')
type DevLink = import('../src/lib/types').DevLink
type Db = import('../supabase/functions/github/record').Db

const { check, done } = reporter()
freezeToday(TODAY)

// ---------------- finding issue keys ----------------
check('a key is found in a sentence', issueKeys('Fix WEB-12: the footer').join() === 'WEB-12')
check('in a lower-case branch name too, stored upper case', issueKeys('feature/web-12-footer-links').join() === 'WEB-12')
check('several keys, each once, in order', issueKeys('WEB-12 and OPS-3, again WEB-12').join() === 'WEB-12,OPS-3')
check('leading zeros are not a different issue', issueKeys('WEB-012').join() === 'WEB-12')
check('part of a longer word is not a key', issueKeys('preweb-12x and v2-0beta').length === 0, issueKeys('preweb-12x and v2-0beta').join())
check('nothing in, nothing out', issueKeys('').length === 0 && issueKeys(null).length === 0)
check('a flood of keys is capped', issueKeys(Array.from({ length: 60 }, (_, i) => `WEB-${i + 1}`).join(' ')).length === 20)

// ---------------- reading deliveries ----------------
const repository = { full_name: 'Elevance-Labs/site', html_url: 'https://github.com/Elevance-Labs/site' }
const push = parse('push', {
  ref: 'refs/heads/feature/web-2-hero',
  repository,
  sender: { login: 'sara' },
  head_commit: { timestamp: '2026-10-20T10:00:00Z' },
  commits: [
    { id: 'a1b2c3d4e5f6', message: 'WEB-2 hero banner\n\nlonger text', url: 'https://github.com/Elevance-Labs/site/commit/a1b2c3d4e5f6', timestamp: '2026-10-20T10:00:00Z', author: { username: 'sara' } },
    { id: 'ffff', message: 'tidy up', url: 'https://github.com/Elevance-Labs/site/commit/ffff', timestamp: '2026-10-20T10:01:00Z', author: { name: 'Sara' } },
    { id: 'eeee', message: 'WEB-2 WEB-5 shared styles', url: 'javascript:alert(1)', timestamp: '2026-10-20T10:02:00Z' },
  ],
})
const branch = push.links.find((l) => l.kind === 'branch')
check('a push to a branch named for an issue links the branch', branch?.key === 'WEB-2' && branch.ref === 'feature/web-2-hero', JSON.stringify(branch))
check('…with a link to it on GitHub', branch?.url === 'https://github.com/Elevance-Labs/site/tree/feature/web-2-hero')
const commits = push.links.filter((l) => l.kind === 'commit')
check('a commit is linked to the issue its message names', commits.length === 1 && commits[0].key === 'WEB-2' && commits[0].ref === 'a1b2c3d4e5f6', JSON.stringify(commits))
check('…by the first line of its message', commits[0]?.title === 'WEB-2 hero banner' && commits[0].author === 'sara')
check('a commit that names no issue links nothing', !push.links.some((l) => l.ref === 'ffff'))
check('an address that is not https is never kept', !push.links.some((l) => l.ref === 'eeee'))

check('a push to a tag is not a branch', parse('push', { ref: 'refs/tags/v1', repository, commits: [] }).links.length === 0)
const deleted = parse('push', { ref: 'refs/heads/feature/web-2-hero', deleted: true, repository })
check('a deleted branch takes its link away', deleted.removed.length === 1 && deleted.removed[0].ref === 'feature/web-2-hero' && deleted.links.length === 0)
check('so does the delete event', parse('delete', { ref_type: 'branch', ref: 'web-2', repository }).removed[0]?.ref === 'web-2')
check('a new branch is linked as soon as it exists', parse('create', { ref_type: 'branch', ref: 'web-5-pricing', repository }).links[0]?.key === 'WEB-5')

const prEvent = (extra: object) =>
  parse('pull_request', {
    repository,
    pull_request: { number: 7, title: 'Hero banner (WEB-2)', html_url: 'https://github.com/Elevance-Labs/site/pull/7', state: 'open', draft: false, merged: false,
      head: { ref: 'feature/web-2-hero' }, user: { login: 'sara' }, updated_at: '2026-10-20T11:00:00Z', ...extra },
  })
const pr = (extra: object) => prEvent(extra).links
check('a pull request is linked by its title or its branch, once per issue', pr({}).length === 1 && pr({})[0].key === 'WEB-2' && pr({})[0].ref === '7')
check('named only by its branch, it is still linked', pr({ title: 'Hero banner' })[0]?.key === 'WEB-2')
check('one that names two issues is on both', pr({ title: 'WEB-2 and WEB-5' }).map((l) => l.key).join() === 'WEB-2,WEB-5')
check('its state is open, draft, merged or closed',
  [pr({})[0].state, pr({ draft: true })[0].state, pr({ state: 'closed', merged: true })[0].state, pr({ state: 'closed' })[0].state].join() === 'open,draft,merged,closed')
check('an event nobody asked for is nothing', parse('issues', { repository }).links.length === 0 && parse('push', {}).links.length === 0)
check('it keeps its branch', pr({ head: { ref: 'feature/web-2-hero', repo: repository } })[0].branch === 'feature/web-2-hero')
check('…but not a fork’s, which is no branch of this repo', pr({ head: { ref: 'web-2', repo: { full_name: 'someone/site' } } })[0].branch === null)

// ---------------- recording them ----------------
reset()
asService(true)
const db = supabase as unknown as Db
const recorded = () => table('issue_dev_links').map((l) => `${l.kind} ${l.ref} ${l.issue_id} ${l.state}`).join('; ')
await record(db, push)
check('a push is recorded on the issue it names', recorded() === 'branch feature/web-2-hero i-web-2 null; commit a1b2c3d4e5f6 i-web-2 null', recorded())
await record(db, push)
check('…once, however often it is delivered', table('issue_dev_links').length === 2)
await record(db, parse('create', { ref_type: 'branch', ref: 'utf-8-names', repository }))
check('what only looks like a key links nothing', table('issue_dev_links').length === 2)
await record(db, prEvent({ title: 'WEB-2 and WEB-5' }))
await record(db, prEvent({ title: 'WEB-2 and WEB-5', state: 'closed', merged: true }))
check('a pull request merged is merged on every issue it names',
  recorded().endsWith('pull_request 7 i-web-2 merged; pull_request 7 i-web-5 merged'), recorded())
await record(db, prEvent({ title: 'Only the hero' }))
check('one that stops naming an issue leaves it', recorded().endsWith('null; pull_request 7 i-web-2 open'), recorded())
await record(db, prEvent({ title: 'Nothing', head: { ref: 'tidy' } }))
check('…or every issue', !recorded().includes('pull_request'), recorded())
await record(db, deleted)
check('a deleted branch goes, its commits stay', recorded() === 'commit a1b2c3d4e5f6 i-web-2 null', recorded())
failNext('issue_dev_links.upsert', { code: 'XX000', message: 'down' })
check('a write that fails is an error, for GitHub to show', await record(db, push).then(() => false, () => true))
asService(false)

// ---------------- order ----------------
const link = (id: string, kind: DevLink['kind'], at: string, extra: Partial<DevLink> = {}): DevLink => ({
  id, issue_id: 'i-web-2', kind, repo: 'Elevance-Labs/site', ref: id, title: `title ${id}`, url: `https://github.com/x/${id}`,
  state: null, author: 'sara', happened_at: at, updated_at: at, branch: null, ...extra,
})
check('pull requests first, then branches, then commits, newest first',
  sortDevLinks([link('c1', 'commit', '2026-10-01'), link('b', 'branch', '2026-10-02'), link('c2', 'commit', '2026-10-03'), link('p', 'pull_request', '2026-09-01')])
    .map((l) => l.id).join() === 'p,b,c2,c1')

check('the pull request a card shows: an open one before any other, else the newest finished',
  leadingPull([link('1', 'pull_request', '2026-10-03', { state: 'merged' }), link('2', 'pull_request', '2026-10-01', { state: 'open' })])?.id === '2' &&
  leadingPull([link('1', 'pull_request', '2026-10-03', { state: 'merged' }), link('3', 'pull_request', '2026-10-04', { state: 'merged' })])?.id === '3' &&
  leadingPull([link('b', 'branch', '2026-10-03')]) === null)

const devIssue = (key: string) => ({ id: key, key, title: `title ${key}`, type_id: 't-task', place: 'board' as const, status_id: 'st' })
const sections = devSections(devEntries([
  { ...link('7', 'pull_request', '2026-10-05', { state: 'draft', branch: 'web-2' }), issue: devIssue('WEB-2') },
  { ...link('7', 'pull_request', '2026-10-05', { state: 'draft', branch: 'web-2' }), id: '7b', issue: devIssue('WEB-5') },
  { ...link('6', 'pull_request', '2026-10-04', { state: 'closed' }), issue: devIssue('WEB-2') },
  { ...link('web-2', 'branch', '2026-10-05'), issue: devIssue('WEB-2') },
  { ...link('web-2', 'branch', '2026-10-05', { repo: 'Elevance-Labs/api' }), id: 'api', issue: devIssue('WEB-2') },
]))
check('a pull request naming two issues is one entry', sections.open.length === 1 && sections.open[0].issues.map((i) => i.key).join() === 'WEB-2,WEB-5')
check('closed ones are finished', sections.finished.map((e) => e.ref).join() === '6')
check('a branch with a pull request isn’t listed again; the same name in another repo is', sections.branches.map((e) => e.repo).join() === 'Elevance-Labs/api')

// ---------------- on the issue ----------------
const copied: string[] = []
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { copied.push(t) } } })
const section = () => document.querySelector('[data-development]')

reset()
signInAs(PEOPLE.member)
await mountApp('/browse/WEB-2')
const toggle = () => section()?.querySelector('[aria-controls]')
check('an issue with no code has its Development folded: the title, the key to copy, a toggle',
  await waitFor(() => section()) && toggle()?.getAttribute('aria-expanded') === 'false' && button('Copy WEB-2')?.textContent === 'WEB-2' && !document.querySelector('[data-linking-help]'))
check('…after the fields, before when it was created',
  !!(field('Due date')!.compareDocumentPosition(section()!) & 4) &&
  !!(section()!.compareDocumentPosition([...document.querySelectorAll('span')].find((e) => e.textContent?.startsWith('Created '))!) & 4))
await click(button('Copy WEB-2'))
check('copying the key doesn’t open it', copied.join() === 'WEB-2' && toggle()?.getAttribute('aria-expanded') === 'false')
copied.length = 0
await click(toggle())
check('opened, it says how to link some', await waitFor(() => section()?.textContent?.includes('Put the key in the branch name')) && toggle()?.getAttribute('aria-expanded') === 'true')
const examples = [...document.querySelectorAll('[data-linking-help] [title]')].map((e) => e.textContent)
check('…with a branch, only the key, and a pull request title', examples.join() === 'web-2,WEB-2 Hero banner', examples.join())
check('…and that branch would link itself', issueKeys(examples[0]).join() === 'WEB-2')
check('the button says it copied', await waitFor(() => !!button('Copied')))

reset()
table('projects').find((p) => p.id === 'pr-web')!.disabled_features = ['development']
table('issue_dev_links').push({ ...link('7', 'pull_request', '2026-10-20', { state: 'open' }) })
signInAs(PEOPLE.member)
await mountApp('/browse/WEB-2')
await waitFor(() => text().includes('Hero banner'))
await settle()
check('with Development off, the issue shows none of it', !section() && !button('Copy WEB-2'))
await mountApp('/projects/WEB/cycles')
await waitFor(() => document.querySelector('[data-issue="WEB-2"]'))
await settle()
check('…nor do cards', !document.querySelector('[data-pull]'))

reset()
const fixtures: DevLink[] = [
  link('7', 'pull_request', '2026-10-20T11:00:00Z', { title: 'Hero banner (WEB-2)', state: 'open', url: 'https://github.com/Elevance-Labs/site/pull/7', branch: 'feature/web-2-hero' }),
  link('feature/web-2-hero', 'branch', '2026-10-19T09:00:00Z'),
  ...Array.from({ length: 7 }, (_, i) => link(`abcdef${i}999`, 'commit', `2026-10-1${i}T09:00:00Z`, { title: `commit ${i}` })),
  { ...link('99', 'pull_request', '2026-10-20T11:00:00Z', { title: 'Someone else’s', state: 'merged', author: 'omar', repo: 'Elevance-Labs/api' }), issue_id: 'i-web-5' },
  { ...link('web-6-form', 'branch', '2026-10-18T09:00:00Z', { author: 'omar' }), issue_id: 'i-web-6' },
  { ...link('5', 'pull_request', '2026-10-20T11:00:00Z', { title: 'Another project’s', state: 'open' }), issue_id: 'i-ops-1' },
]
const withLinks = () => {
  reset()
  table('issue_dev_links').push(...fixtures.map((f) => ({ ...f })))
  signInAs(PEOPLE.member)
}
withLinks()
await mountApp('/browse/WEB-2')
check('with code, the issue’s Development is open', await waitFor(() => section()) && toggle()?.getAttribute('aria-expanded') === 'true')
const devRows = () => [...document.querySelectorAll('[data-dev-link]')]
check('the pull request leads, with its state', devRows()[0]?.getAttribute('data-dev-link') === 'pull_request' && devRows()[0].textContent?.includes('#7') === true && devRows()[0].textContent!.includes('Open'),
  devRows()[0]?.textContent ?? '')
check('then the branch', devRows()[1]?.getAttribute('data-dev-link') === 'branch' && devRows()[1].textContent?.includes('feature/web-2-hero') === true)
check('it no longer explains how to link one', !button('Copy WEB-2') && !document.querySelector('[data-linking-help]'))
check('commits are folded away, counted', devRows().length === 2 && !!button('7 commits'))
await click(button('7 commits'))
check('commits show their short sha', devRows().some((r) => r.textContent?.includes('abcdef6') && r.textContent.includes('commit 6')))
check('a long run of commits is summed up, newest kept', devRows().filter((r) => r.getAttribute('data-dev-link') === 'commit').length === 5 && text().includes('and 2 earlier commits'))
check('each opens GitHub in a new tab, safely',
  [...document.querySelectorAll<HTMLAnchorElement>('[data-dev-link] a')].every((a) => a.target === '_blank' && a.rel.includes('noopener') && a.href.startsWith('https://github.com/')))
check('another issue’s pull request is not shown here', !text().includes('Someone else’s'))
await click(toggle())
check('it can be folded away', await waitFor(() => !document.querySelector('[data-dev-link]')))

await mountApp('/browse/WEB-6')
check('a branch with no pull request yet still says how', await waitFor(() => section()?.textContent?.includes('web-6-form')) && !!button('Copy WEB-6'))

// ---------------- on the board ----------------
withLinks()
await mountApp('/projects/WEB/cycles')
check('a card with a pull request is marked with its state', await waitFor(() => document.querySelector('[data-issue="WEB-2"] [data-pull="open"]')))
check('…and only those with one', document.querySelectorAll('[data-pull]').length === 1)

// ---------------- the project's tab ----------------
withLinks()
await mountApp('/projects/WEB/development')
const part = (title: string) => document.querySelector(`[data-dev-section="${title}"]`)
check('the tab leads with open pull requests, beside their issue', await waitFor(() => part('Open pull requests')) &&
  part('Open pull requests')!.textContent!.includes('#7') && !!part('Open pull requests')!.querySelector('[data-issue="WEB-2"]'), text().slice(0, 400))
check('then the merged and closed', part('Merged and closed')?.textContent?.includes('Someone else’s') === true)
check('a branch is listed until a pull request comes from it',
  part('Branches without a pull request')?.querySelectorAll('[data-dev-link]').length === 1 && part('Branches without a pull request')!.textContent!.includes('web-6-form'))
check('then the latest commits, newest first', part('Latest commits')?.querySelector('[data-dev-link]')?.textContent?.includes('commit 6') === true)
check('another project’s are not here', !text().includes('Another project’s'))
await typeInto('Filter development', 'pricing')
check('the filter finds by the issue’s title too', await waitFor(() => !part('Open pull requests')) && !!part('Merged and closed'))
check('…and is in the address', location.search === '?q=pricing', location.search)
await click(part('Merged and closed')!.querySelector('a[data-issue="WEB-5"]'))
check('its issue opens over the tab', await waitFor(() => location.search.includes('issue=WEB-5')) && location.pathname === '/projects/WEB/development')

withLinks()
await mountApp('/projects/WEB/development?author=omar&repo=Elevance-Labs%2Fapi')
check('by author and repository, from the address', await waitFor(() => part('Merged and closed')) && document.querySelectorAll('[data-dev-link]').length === 1)

reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/development')
check('with nothing yet it says how to link work', await waitFor(() => text().includes('No pull requests, branches or commits yet')) && text().includes('GitHub may not be connected'))

reset()
signInAs(PEOPLE.member)
failNext('issue_dev_links.select', { code: 'XX000', message: 'down' })
await mountApp('/projects/WEB/development')
check('a read that fails says so, not that there is nothing', await waitFor(() => document.querySelector('[data-project-page] [role="alert"]')) && !text().includes('No pull requests, branches'))

// ---------------- turning it on ----------------
reset()
table('projects').find((p) => p.id === 'pr-web')!.disabled_features = ['development']
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/development')
check('off, its address lands on the summary', await waitFor(() => location.pathname === '/projects/WEB'))
await mountApp('/projects/WEB/settings?tab=features')
await waitFor(() => document.querySelector('input[aria-label="Development"]'))
await click(document.querySelector('input[aria-label="Development"]'))
check('a project admin turns it on in Settings', await waitFor(() => JSON.stringify(captured.updates.at(-1)?.values) === '{"disabled_features":[]}'))
check('…and the tab is there', await waitFor(() => [...document.querySelectorAll('[role="tab"]')].some((t) => t.textContent === 'Development')))

done()
