// Reporting a bug or a suggestion: the button at the foot of the navigation
// (above Collapse, on the rail, on a phone), its dialog, what is sent, and
// the Google Chat message the `feedback` function makes of it.
import { setupDom, setScreen, reporter, click, settle, dialog, waitFor, button, submit, text, type } from './setup'
setupDom()

const { MAX_FEEDBACK } = await import('../src/lib/feedback')
const chat = await import('../supabase/functions/feedback/message')
const { mountApp } = await import('./app')
const { reset, signInAs, PEOPLE, captured, failNext } = await import('./mockSupabase')

const { check, done } = reporter()

const inNav = (label: string) => document.querySelector<HTMLElement>(`.MuiDrawer-root [aria-label="${label}"]`)
const report = () => inNav('Give Feedback')
const sent = () => captured.functions.filter((f) => f.name === 'feedback').map((f) => f.body as { kind: string; message: string })
const before = (a: Element | null, b: Element | null) => !!a && !!b && (a.compareDocumentPosition(b) & 4) !== 0

// ---------------- the button and dialog ----------------
reset()
signInAs(PEOPLE.member)
window.localStorage.clear()
await mountApp('/dashboard')
check('the button is above Collapse', before(report(), inNav('Collapse navigation')))
check('…and above Install', before(report(), inNav('Install app')))

await click(report())
await waitFor(dialog)
const pressed = () => [...dialog()!.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent).join()
check('it opens on Bug', pressed() === 'Bug', pressed())

await submit(dialog()!.querySelector('textarea'))
check('nothing is sent without a message', sent().length === 0 && dialog()!.textContent?.includes('Write a message first.'))

await click(button('Suggestion', dialog()!))
await type('Message', '  Dark mode for charts\nplease  ')
failNext('functions.feedback', { message: 'It couldn\'t be sent right now. Try again in a moment.' })
await submit(dialog()!.querySelector('textarea'))
check('a failure is said', dialog()?.textContent?.includes('couldn\'t be sent right now'))
check('…and the words are kept', dialog()?.querySelector('textarea')?.value.includes('Dark mode for charts'))

await submit(dialog()!.querySelector('textarea'))
await waitFor(() => !dialog())
check('sent: only the kind and the message, trimmed',
  JSON.stringify(sent().at(-1)) === JSON.stringify({ kind: 'suggestion', message: 'Dark mode for charts\nplease' }), JSON.stringify(sent()))
check('the dialog closes and says thanks', !dialog() && text().includes('it’s been sent to the team'))

await click(report())
await waitFor(dialog)
check('opened again, it starts empty', dialog()!.querySelector('textarea')?.value === '' && pressed() === 'Bug')
await click(button('Cancel', dialog()!))
await waitFor(() => !dialog())

await click(inNav('Collapse navigation'))
await settle()
check('on the rail it is an icon', report() !== null && !report()!.textContent?.trim() && before(report(), inNav('Expand navigation')))

// ---------------- a phone ----------------
setScreen({ width: 390 })
window.localStorage.clear()
await mountApp('/dashboard')
await click(document.querySelector('[aria-label="Open navigation"]'))
await waitFor(report)
await click(report())
await waitFor(() => dialog()?.querySelector('textarea'))
check('on a phone it opens from the navigation too', !!dialog()?.querySelector('textarea'))
setScreen({ width: 1280 })

// ---------------- the Chat message ----------------
const from = { full_name: 'Sara <users/all> *Iqbal*', email: 'sara@elevancelabs.com', title: 'QA', app_role: 'member' }
const message = chat.feedbackMessage('bug', 'Save <b>fails</b> & hangs\non the board', from)
const card = JSON.stringify(message.cardsV2)
check('the message says what and from whom, and can\'t mention anyone', message.text === '🐞 Bug report from *Sara users/all Iqbal*', message.text)
check('what was typed is escaped, its lines kept', card.includes('Save &lt;b&gt;fails&lt;/b&gt; &amp; hangs<br>on the board'), card)
check('the person\'s details are in it', card.includes('sara@elevancelabs.com') && card.includes('"QA"') && card.includes('"Member"'))
check('a suggestion has its own emoji, in the card too', JSON.stringify(chat.feedbackMessage('suggestion', 'x', from)).split('💡 Suggestion').length === 3)
check('no title, no line for it', !JSON.stringify(chat.feedbackMessage('suggestion', 'x', { ...from, title: null })).includes('"Title"'))

check('the limit is the same on both sides', chat.MAX_FEEDBACK === MAX_FEEDBACK)
check('a request is trimmed', JSON.stringify(chat.readFeedback({ kind: 'bug', message: ' a ' })) === '{"kind":"bug","message":"a"}')
for (const [name, body] of [
  ['no body', null], ['another kind', { kind: 'praise', message: 'a' }], ['an empty message', { kind: 'bug', message: '  ' }],
  ['a message that isn\'t text', { kind: 'bug', message: 5 }], ['one too long', { kind: 'bug', message: 'a'.repeat(MAX_FEEDBACK + 1) }],
] as const) check(`refused: ${name}`, 'error' in chat.readFeedback(body))

done()
