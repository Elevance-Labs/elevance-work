// Web links on an issue: adding one with the page's title suggested and its
// icon shown, changing and removing it, and what the `link-preview` function
// reads of a page (and refuses to).
import { setupDom, reporter, button, buttons, click, dialog, labelled, settle, settleLazy, submit, typeInto, waitFor } from './setup'
setupDom()

const { mountApp } = await import('./app')
const { reset, signInAs, captured, failNext, linkPreviews, table, PEOPLE } = await import('./mockSupabase')
const { linkName, readUrl, shortUrl } = await import('../src/lib/webLinks')
const page = await import('../supabase/functions/link-preview/page')
const { preview } = await import('../supabase/functions/link-preview/preview')

const { check, done } = reporter()

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const lookups = () => captured.functions.filter((f) => f.name === 'link-preview').map((f) => (f.body as { url: string }).url)
const lastInsert = () => captured.inserts.filter((i) => i.table === 'issue_web_links').at(-1)?.rows[0]
const rows = () => [...dialog()!.querySelectorAll<HTMLElement>('[data-web-link]')]
const address = () => labelled('Link address', dialog()!)
const title = () => labelled('Link title (optional)', dialog()!)
const icons = (root: ParentNode = dialog()!) => [...root.querySelectorAll<HTMLImageElement>('img[data-site-icon]')].map((i) => i.getAttribute('src'))
// Other sections have an Add of their own.
const addAnother = () => button('Add', [...dialog()!.querySelectorAll('h2')].find((h) => h.textContent === 'Web links')!.parentElement!)
const open = async (key: string) => {
  await mountApp(`/projects/WEB/issues?issue=${key}`)
  await settleLazy()
  await waitFor(() => !!dialog()?.querySelector('h1'))
}

// ---------------- adding one ----------------
reset()
signInAs(PEOPLE.member)
linkPreviews.pages['https://example.com/brief'] = { title: 'The brief', icon: PNG }
await open('WEB-2')
await click(button('Add link', dialog()!))
check('Add link opens the form, the address focused', document.activeElement === address())
check('…and its button folds away', !button('Add link', dialog()!))

await submit(address())
check('an address is needed', !!dialog()?.textContent?.includes('Enter a web address') && !lastInsert())

await typeInto('Link address', 'example.com/brief')
check('a pasted link is looked up', await waitFor(() => title()?.value === 'The brief'), title()?.value)
check('…once, with its scheme', lookups().join() === 'https://example.com/brief', lookups().join())
check('…its icon shown beside it', icons().join() === PNG)
await submit(address())
check('it is added with the suggested title and the icon', await waitFor(() => rows().length === 1) &&
  JSON.stringify(lastInsert()) === JSON.stringify({ issue_id: 'i-web-2', url: 'https://example.com/brief', title: 'The brief', icon: PNG }), JSON.stringify(lastInsert()))
const link = () => rows()[0].querySelector('a')!
check('…and listed: icon, title, site, opening in a new tab', icons(rows()[0]).join() === PNG && link().textContent === 'The brief' &&
  !!rows()[0].textContent?.includes('example.com') && link().href === 'https://example.com/brief' && link().target === '_blank' &&
  link().rel === 'noopener noreferrer')
check('…the form closed', !address())

// ---------------- your own title ----------------
linkPreviews.pages['https://example.com/two'] = { title: 'Suggested', icon: null }
await click(addAnother())
await typeInto('Link title (optional)', 'My words')
await typeInto('Link address', 'https://example.com/two')
await waitFor(() => lookups().includes('https://example.com/two'))
await settle(50)
check('a title of your own is never replaced', title()?.value === 'My words', title()?.value)
await submit(address())
await waitFor(() => rows().length === 2)
check('…and is what is saved', lastInsert()?.title === 'My words' && lastInsert()?.icon === null)
check('a site with no icon gets a plain one', icons(rows()[1]).length === 0 && !!rows()[1].querySelector('svg'))

// ---------------- a page that says nothing ----------------
failNext('functions.link-preview', { message: 'down' })
await click(addAnother())
await typeInto('Link address', 'https://www.example.com/a/b/')
await waitFor(() => lookups().includes('https://www.example.com/a/b/'))
await settle(50)
check('a failed lookup says nothing, and shows what the link will be called', title()?.value === '' && title()?.placeholder === 'example.com/a/b', title()?.placeholder)
await submit(address())
await waitFor(() => rows().length === 3)
check('…the link is added all the same, under its address', lastInsert()?.title === null && rows()[2].querySelector('a')?.textContent === 'example.com/a/b')

// ---------------- adding before the page has answered ----------------
linkPreviews.pages['https://slow.example/'] = { title: 'Slow page', icon: PNG }
let answer = () => {}
linkPreviews.wait = new Promise((resolve) => { answer = resolve })
await click(addAnother())
// Not through typeInto and submit: they wait for the lookup's spinner to go, which is what is held up here.
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const enter = async () => {
  address()!.closest('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  await pause(30)
}
Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(address(), 'https://slow.example')
address()!.dispatchEvent(new window.Event('input', { bubbles: true }))
await pause(30)
await enter()
await enter()
check('added at once, it waits for the page', rows().length === 3 && address()?.disabled === true, `${rows().length} ${address()?.disabled}`)
answer()
await waitFor(() => rows().length === 4)
await settle(50)
check('…then keeps its title and icon, added once', rows().length === 4 && lastInsert()?.title === 'Slow page' && lastInsert()?.icon === PNG, `${rows().length} ${JSON.stringify(lastInsert())}`)
check('…looked up once', lookups().filter((u) => u === 'https://slow.example/').length === 1)

// ---------------- changing and removing ----------------
linkPreviews.wait = null
const asked = lookups().length
await click(button('Edit link The brief', dialog()!))
check('a link opens for editing as it is', address()?.value === 'https://example.com/brief' && title()?.value === 'The brief' && icons().includes(PNG))
await typeInto('Link title (optional)', '')
await click(button('Cancel', dialog()!))
check('…and Cancel leaves it be', !address() && link().textContent === 'The brief' && table('issue_web_links')[0].title === 'The brief')
await click(button('Edit link The brief', dialog()!))
await typeInto('Link title (optional)', '')
await click(button('Save link', dialog()!))
await waitFor(() => rows().length === 4)
check('…its title taken away, it goes by its address', table('issue_web_links')[0].title === null && link().textContent === 'example.com/brief', link().textContent)
check('…the page not looked up again', lookups().length === asked, lookups().join())
check('…nor its icon lost', icons(rows()[0]).join() === PNG)

failNext('issue_web_links.delete', { code: '42501', message: 'permission denied' })
await click(button('Remove link My words', dialog()!))
check('a link that can\'t be removed stays, and says why', rows().length === 4 && !!dialog()!.querySelector('.MuiAlert-root'))
await click(button('Remove link My words', dialog()!))
check('…and goes once it can', await waitFor(() => rows().length === 3) && !table('issue_web_links').some((l) => l.title === 'My words'))

// ---------------- others' links ----------------
table('issue_web_links').push({ id: 'wl-amna', issue_id: 'i-web-2', url: 'https://amna.example/', title: 'Amna’s', icon: null, created_by: 'p-amna', created_at: new Date().toISOString() })
await open('WEB-2')
check('a member changes someone else\'s link but doesn\'t remove it',
  !!button('Edit link Amna’s', dialog()!) && !button('Remove link Amna’s', dialog()!))
signInAs(PEOPLE.viewer)
await open('WEB-2')
check('a viewer reads the links and changes none', rows().length === 4 && !buttons('Add link', dialog()!).length &&
  !dialog()!.querySelector('[aria-label^="Edit link"], [aria-label^="Remove link"]'))

// ---------------- addresses ----------------
for (const [typed, want] of [
  ['https://a.example/x?y=1#z', 'https://a.example/x?y=1#z'], ['  a.example/x ', 'https://a.example/x'], ['http://localhost:5173/x', 'http://localhost:5173/x'],
  ['todo', null], ['two words.com', null], ['javascript:alert(1)', null], ['ftp://a.example', null], ['mailto:a@b.example', null], ['', null],
] as const) check(`an address: "${typed}"`, readUrl(typed) === want, String(readUrl(typed)))
check('a link with no title goes by its address, readable', shortUrl('https://www.a.example/caf%C3%A9/') === 'a.example/café' &&
  linkName({ title: null, url: 'https://a.example/%E0%A4%A' }) === 'a.example/%E0%A4%A')

// ---------------- the function: what may be read ----------------
for (const url of ['http://localhost/x', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://kong:8000/', 'http://kong/',
  'https://db.internal/', 'https://printer.local./', 'https://a.example:8443/', 'https://me:pw@a.example/', 'file:///etc/passwd', 'nonsense']) {
  check(`never read: ${url}`, page.publicUrl(url) === null)
}
check('a public address is', page.publicUrl('https://a.example/x')?.href === 'https://a.example/x')
check('inside addresses are told from outside ones',
  ['10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '127.0.0.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '2002:a00:1::'].every((ip) => !page.isPublicAddress(ip)) &&
  ['93.184.216.34', '172.32.0.1', '2606:4700::1111'].every((ip) => page.isPublicAddress(ip)))

// ---------------- the function: titles and icons ----------------
check('the title for sharing comes first, entities read',
  page.titleOf(`<title>Site</title><meta content='Tom &amp; Jerry&#39;s > "x"' property="og:title">`) === 'Tom & Jerry\'s > "x"')
check('…else the page\'s own, on one line', page.titleOf('<head><TITLE data-x="1">\n  A  page\n &ndash; Site </TITLE>') === 'A page – Site')
check('…or none', page.titleOf('<title> </title><meta name="og:title" content="">') === null)
check('a long title is cut to fit', page.titleOf(`<title>${'word '.repeat(100)}</title>`)!.length <= 200)
check('icons: the right size first, then the rest, then /favicon.ico', page.iconsOf(
  '<link rel="apple-touch-icon" href="/touch.png"><link rel="stylesheet" href="/a.css"><link rel="shortcut icon" href="old.ico"><link rel=icon sizes=32x32 href=//cdn.example/32.png>',
  'https://a.example/docs/x').join() === 'https://cdn.example/32.png,https://a.example/docs/old.ico,https://a.example/touch.png,https://a.example/favicon.ico')
const began = Date.now()
page.titleOf('<meta "'.repeat(150_000))
page.iconsOf('<link a="'.repeat(110_000), 'https://a.example')
check('a page made to be slow isn\'t', Date.now() - began < 3000, `${Date.now() - began} ms`)

// ---------------- the function: on a pretend network ----------------
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const html = (body: string, status = 200) => () => new Response(body, { status, headers: { 'content-type': 'text/html' } })
const image = (bytes: BodyInit) => () => new Response(bytes, { headers: { 'content-type': 'image/png' } })
const to = (location: string) => () => new Response(null, { status: 302, headers: { location } })
let fetched: string[] = []
const look = (url: string, web: Record<string, () => Response>, ips: Record<string, string[]> = {}) => {
  fetched = []
  return preview({
    async fetch(at) {
      fetched.push(at)
      if (!web[at]) throw new TypeError('unreachable')
      return web[at]()
    },
    resolve: async (host) => ips[host] ?? null,
  }, url)
}
const is = (got: { title: string | null; icon: string | null }, wantTitle: string | null, wantIcon: string | null) =>
  got.title === wantTitle && got.icon === wantIcon

const site = { 'https://a.example/favicon.ico': image(png) }
check('a page: its title and icon', is(await look('https://a.example/x', { ...site, 'https://a.example/x': html('<title>X</title>') }), 'X', PNG))
check('…after a redirect', is(await look('http://a.example/', { ...site, 'http://a.example/': to('https://a.example/home'), 'https://a.example/home': html('<title>Home</title>') }), 'Home', PNG))
check('a page behind a sign-in gives no title, the site its icon', is(await look('https://a.example/doc', {
  ...site, 'https://a.example/doc': to('https://accounts.b.example/login'), 'https://accounts.b.example/login': html('<title>Sign in</title><link rel=icon href=/b.png>') }), null, PNG))
check('neither does an error page', is(await look('https://a.example/x', { ...site, 'https://a.example/x': html('<title>Not found</title>', 404) }), null, PNG))
check('a page that is down gives nothing', is(await look('https://a.example/x', {}), null, null))
check('something that isn\'t a page keeps the site\'s icon', is(await look('https://a.example/x.png', { ...site, 'https://a.example/x.png': image(png) }), null, PNG))
check('an icon that isn\'t an image is left out', is(await look('https://a.example/x', {
  'https://a.example/x': html('<title>X</title>'), 'https://a.example/favicon.ico': image('<!doctype html><svg></svg>') }), 'X', null))
check('…and so is a huge one', is(await look('https://a.example/x', {
  'https://a.example/x': html('<title>X</title>'), 'https://a.example/favicon.ico': image(new Uint8Array(70_000).fill(1).map((b, i) => png[i] ?? b)) }), 'X', null))
check('an SVG icon is known by what is in it', (await look('https://a.example/x', {
  'https://a.example/x': html('<link rel=icon href=i.svg>'), 'https://a.example/i.svg': image('<svg xmlns="http://www.w3.org/2000/svg"/>') })).icon?.startsWith('data:image/svg+xml;base64,'))
check('a redirect into a private network isn\'t followed', is(await look('https://a.example/x', {
  'https://a.example/x': to('http://169.254.169.254/latest'), 'http://169.254.169.254/latest': html('<title>Secrets</title>') }), null, null) &&
  !fetched.some((u) => u.includes('169.254')), fetched.join())
check('…nor is a public name that points into one', is(await look('https://a.example/x', { ...site, 'https://a.example/x': html('<title>Inside</title>') },
  { 'a.example': ['10.0.0.5'] }), null, null) && !fetched.length)
check('redirects in a circle end', is(await look('https://a.example/x', { 'https://a.example/x': to('/x') }), null, null) && fetched.length < 10)
let sent = 0
const endless = () => new Response(new ReadableStream({ pull(c) { sent++; c.enqueue(new TextEncoder().encode(sent === 1 ? '<title>Long</title>' : 'x'.repeat(50_000))) } }), { headers: { 'content-type': 'text/html' } })
check('a page without end is read only so far', (await look('https://a.example/x', { 'https://a.example/x': endless })).title === 'Long' && sent < 40, String(sent))

done()
