// The Help Center: every guide in src/help (what it links to and shows is
// there), its search, the modal and its address, and where it opens from.
import { setupDom, setScreen, reporter, click, settle, dialog, waitFor, typeInto, labelled, text, button } from './setup'
setupDom()

const { HELP_TOPICS, findGuides, helpParam, hideAppLinks, markWords, parseGuide, searchHelp, showAppLinks, snippetOf, withHelp } = await import('../src/lib/help')
const { GUIDES, helpImage } = await import('../src/help')
const { TOOLS } = await import('../supabase/functions/api/tools')
const { mountApp, location } = await import('./app')
const { reset, signInAs, PEOPLE } = await import('./mockSupabase')

const { check, done } = reporter()

// ---------------- the guides as written ----------------
check('the first topic has its four guides, in order', GUIDES.filter((g) => g.topic === 'Apps and APIs').map((g) => g.slug).join() ===
  'connect-chatgpt,connect-claude,connect-mcp,rest-api', GUIDES.map((g) => g.slug).join())
for (const g of GUIDES) {
  const markdown = g.sections.flatMap((s) => s.blocks).map((b) => (b.kind === 'text' ? b.markdown : b.kind === 'code' ? b.code : '')).join('\n')
  check(`${g.slug}: has a title, summary, words and a known topic`, g.title && g.summary && g.sections.length && HELP_TOPICS.includes(g.topic) && !g.slug.includes('.'))
  const ids = g.sections.map((s) => s.id)
  check(`${g.slug}: each section has an address of its own`, new Set(ids).size === ids.length, ids.join())
  check(`${g.slug}: every {{value}} is filled in`, !/\{\{/.test(markdown))
  const links = [...markdown.matchAll(/\]\((guide|open):([^)]+)\)/g)]
  check(`${g.slug}: its links in the app go somewhere`, links.every(([, kind, to]) => {
    if (kind === 'open') return ['tokens', 'feedback'].includes(to)
    const [slug, section] = to.split('.')
    return GUIDES.find((x) => x.slug === slug)?.sections.some((s) => !section || s.id === section)
  }), links.map((l) => l[0]).join())
  check(`${g.slug}: its images are there`, g.sections.flatMap((s) => s.blocks).every((b) => b.kind !== 'image' || (b.alt && helpImage(b.file))) && !/!\[/.test(markdown))
}
const api = GUIDES.find((g) => g.slug === 'rest-api')!
const apiText = api.sections.map((s) => s.text).join(' ')
check('the REST guide names every tool there is', TOOLS.every((t) => apiText.includes(t.name)), TOOLS.filter((t) => !apiText.includes(t.name)).map((t) => t.name).join())

// ---------------- reading and searching ----------------
const sample = parseGuide('one', '---\ntitle: One: more\ntopic: Apps and APIs\nsummary: S\n---\nIntro **bold** [here](guide:two).\n\n## What’s next?\n\n```Say\n## not a heading\n{{api}}\n```\n', { api: 'https://x' })
check('a file becomes sections; a heading in a code block is code', sample.title === 'One: more' && sample.sections.map((s) => s.id).join() === ',whats-next' &&
  JSON.stringify(sample.sections[1].blocks) === JSON.stringify([{ kind: 'code', label: 'Say', code: '## not a heading\nhttps://x' }]), JSON.stringify(sample))
check('its words are kept without the Markdown', sample.sections[0].text === 'Intro bold here.', sample.sections[0].text)
check('a title match comes first, then sections', searchHelp(GUIDES, 'chatgpt')[0].guide.slug === 'connect-chatgpt' && searchHelp(GUIDES, 'chatgpt')[0].section === null)
check('text is found in its section', searchHelp(GUIDES, 'next_offset').map((h) => helpParam(h.guide.slug, h.section?.id)).join() === 'rest-api.find-issues')
check('no place is listed twice', ['token', 'claude', 'elevance work', 'mcp'].every((q) => {
  const at = searchHelp(GUIDES, q).map((h) => helpParam(h.guide.slug, h.section?.id))
  return at.length > 1 && new Set(at).size === at.length
}))
check('nothing typed, or nothing there, finds nothing', !searchHelp(GUIDES, ' ').length && !searchHelp(GUIDES, 'zebra').length)
check('a snippet shows the word it found', snippetOf(`${'word '.repeat(80)}needle ${'word '.repeat(80)}`, 'needle').includes('needle'))
check('marking takes any characters', markWords('a (b) c', '(b)').filter((p) => p.hit).map((p) => p.text).join() === '(b)')
check('Cmd/Ctrl+S finds guides by what they are about only', findGuides(GUIDES, 'curl').map((g) => g.slug).join() === 'rest-api' && !findGuides(GUIDES, 'footer').length)
check('opening keeps the rest of the address, closing too', withHelp('?q=a&issue=WEB-1', 'home') === '?q=a&issue=WEB-1&help=home' && withHelp('?help=home', null) === '')
check('a link in the app survives the Markdown and the sanitiser', showAppLinks('<a href="https://guide.invalid/rest-api" target="_blank" rel="x">y</a>') ===
  '<a href="#/dashboard?help=rest-api" data-help-guide="rest-api">y</a>' && hideAppLinks('[a](open:tokens)') === '[a](https://open.invalid/tokens)')

// ---------------- the button and the modal ----------------
const inNav = (label: string) => document.querySelector<HTMLElement>(`.MuiDrawer-root [aria-label="${label}"]`)
const before = (a: Element | null, b: Element | null) => !!a && !!b && (a.compareDocumentPosition(b) & 4) !== 0
const help = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Help Center"], [aria-label="Help Center"] [role="dialog"]')
const guide = () => document.querySelector('[data-guide]')?.getAttribute('data-guide')
const param = () => new URLSearchParams(location.search).get('help')

reset()
signInAs(PEOPLE.member)
window.localStorage.clear()
await mountApp('/issues?text=footer')
check('Help is beside Feedback, both above Collapse', before(inNav('Help Center'), inNav('Give Feedback')) &&
  inNav('Help Center')!.parentElement === inNav('Give Feedback')!.parentElement && before(inNav('Give Feedback'), inNav('Collapse navigation')))
await click(inNav('Help Center'))
await waitFor(help)
check('it opens over the page, in the address', param() === 'home' && location.pathname === '/issues' && location.search.includes('text=footer'), location.search)
check('…on the guides there are', document.querySelectorAll('[data-help-card]').length === GUIDES.length)

await click(document.querySelector('[data-help-card="connect-claude"]'))
await waitFor(() => guide() === 'connect-claude')
check('a guide opens, in the address', param() === 'connect-claude', location.search)
check('…with this build’s address to copy', document.querySelector('[data-copyable="Server URL"]')?.textContent?.endsWith('/functions/v1/api/mcp'))
check('…and its picture', !!document.querySelector('[data-guide] img[alt*="Add custom connector"]'))
await click(document.querySelector('[data-guide] [data-help-guide="connect-mcp"]'))
check('a link to another guide opens it here', await waitFor(() => guide() === 'connect-mcp' && param() === 'connect-mcp'), location.search)
await click(document.querySelector('[data-guide] [data-help-open="tokens"]'))
check('a guide can open Apps and API tokens over itself', await waitFor(() => dialog()?.textContent?.includes('Connector address')) && guide() === 'connect-mcp')
await click(button('Close', dialog()!))
await waitFor(() => !text().includes('Connector address'))

await typeInto('Search the guides', 'next_offset')
await waitFor(() => document.querySelector('[data-help-hit]'))
check('search shows the section it is in, the word marked', document.querySelector('[data-help-hit="rest-api.find-issues"] mark')?.textContent === 'next_offset')
labelled('Search the guides')!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
await settle()
check('Enter opens it there, the search cleared', await waitFor(() => guide() === 'rest-api' && param() === 'rest-api.find-issues') &&
  (labelled('Search the guides') as HTMLInputElement).value === '', location.search)
await typeInto('Search the guides', 'zebra')
check('nothing found says so', await waitFor(() => text().includes('Nothing in the guides matches “zebra”')))
labelled('Search the guides')!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
await settle()
check('Esc clears the search first', !!help() && guide() === 'rest-api')
await click(button('Tell us', dialog()!))
check('from a guide you can say what is missing', await waitFor(() => dialog()?.querySelector('textarea')))
await click(button('Cancel', dialog()!))
await waitFor(() => !dialog()?.querySelector('textarea'))
await click(button('Close', dialog()!))
check('closing leaves the page as it was', await waitFor(() => !help()) && location.pathname === '/issues' && location.search === '?text=footer', location.search)

const shown: (string | null)[] = []
window.Element.prototype.scrollIntoView = function (this: Element) {
  shown.push(this.getAttribute('data-help-section'))
}
await mountApp('/dashboard?help=rest-api.errors')
check('a link to a section opens at it', await waitFor(() => shown.includes('errors')), shown.join())

await mountApp('/dashboard?help=gone')
check('a guide that is gone shows the others', await waitFor(() => text().includes('That guide isn’t here any more')) && !!document.querySelector('[data-help-card]'))

// ---------------- Cmd/Ctrl+S ----------------
await mountApp('/todos')
window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }))
await waitFor(() => labelled('Search issues, todos and notes'))
await typeInto('Search issues, todos and notes', 'chatgpt')
await waitFor(() => document.querySelector('[data-result="help:connect-chatgpt"]'))
await click(document.querySelector('[data-result="help:connect-chatgpt"]'))
check('the app’s search finds a guide and opens it over the page', await waitFor(() => guide() === 'connect-chatgpt') && location.pathname === '/todos')

// ---------------- a phone ----------------
setScreen({ width: 390 })
await mountApp('/dashboard')
await click(document.querySelector('[aria-label="Open navigation"]'))
await waitFor(() => inNav('Help Center'))
await click(inNav('Help Center'))
await waitFor(() => document.querySelector('[data-help-card="rest-api"]'))
await click(document.querySelector('[data-help-card="rest-api"]'))
check('on a phone a guide takes the screen', await waitFor(() => guide() === 'rest-api') && !document.querySelector('[data-help-card]') && !labelled('Search the guides'))
await click(document.querySelector('[aria-label="All guides"]'))
check('…with a way back to the list', await waitFor(() => document.querySelector('[data-help-card]')) && param() === 'home')

done()
