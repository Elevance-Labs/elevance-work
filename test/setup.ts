// Shared test harness: a jsdom browser, helpers to drive MUI the way a person
// would, and a tiny reporter. Each test file is a plain script run by
// vite-node (see `yarn test`); it exits non-zero if any check failed.
//
// Call `setupDom()` before importing React, MUI or anything from src/ — they
// read `window` and `document` when first loaded.
import { JSDOM } from 'jsdom'

type Global = Record<string, unknown>

const screen = { width: 1280, displayMode: 'browser', scheme: 'light' }

/**
 * The screen the media queries describe: its width, whether the page is
 * a browser tab (`browser`) or the installed app (`standalone`), and the
 * device's own light or dark setting (`scheme`). Read when a component
 * mounts, so set it before `mountApp`.
 */
export function setScreen(next: Partial<typeof screen>) {
  Object.assign(screen, next)
}

export function setupDom(url = 'http://localhost/') {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url, pretendToBeVisual: true })
  const w = dom.window as unknown as Global
  const g = globalThis as unknown as Global

  g.window = w
  g.document = w.document
  Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true })
  g.getComputedStyle = w.getComputedStyle
  // Not an act() environment: React schedules work as it does in a browser and
  // the helpers below simply wait for it. The mock resolves on later ticks,
  // which act() scopes cannot follow without warnings.
  g.IS_REACT_ACT_ENVIRONMENT = false

  // MUI reaches for these DOM globals directly (focus management, portals, transitions).
  for (const name of [
    'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLFormElement', 'HTMLButtonElement',
    'HTMLDivElement', 'Node', 'Element', 'DocumentFragment', 'ShadowRoot', 'Event', 'MouseEvent',
    'KeyboardEvent', 'FocusEvent', 'CustomEvent', 'DOMRect', 'MutationObserver', 'getSelection',
    'File', 'Blob', 'FileList', 'DataTransfer', 'FormData',
  ]) {
    if (w[name] !== undefined) g[name] = w[name]
  }
  g.requestAnimationFrame = w.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 0)
  g.cancelAnimationFrame = w.cancelAnimationFrame = (id: number) => clearTimeout(id)
  // jsdom has no media queries. Answer min/max-width ones as a 1280px desktop
  // (see `setScreen`), so the layout renders its permanent nav drawer, and
  // display-mode ones as a browser tab, prefers-color-scheme as light.
  w.matchMedia = g.matchMedia = (query: string) => {
    const min = /min-width:\s*([\d.]+)px/.exec(query)
    const max = /max-width:\s*([\d.]+)px/.exec(query)
    const mode = /display-mode:\s*([\w-]+)/.exec(query)
    const scheme = /prefers-color-scheme:\s*(\w+)/.exec(query)
    const matches = mode
      ? mode[1] === screen.displayMode
      : scheme
        ? scheme[1] === screen.scheme
        : (!min || screen.width >= Number(min[1])) && (!max || screen.width <= Number(max[1]))
    return {
      matches, media: query, onchange: null,
      addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
      dispatchEvent: () => false,
    }
  }
  // jsdom has no layout: a rich text editor focused with text in it measures a
  // Range to scroll to the caret, so ranges measure as nothing.
  const R = (w as unknown as { Range: { prototype: Record<string, unknown> } }).Range.prototype
  R.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] })
  R.getBoundingClientRect ??= () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} })
  // jsdom has no layout, so MUI's Autocomplete/Popper need a stub.
  g.ResizeObserver = w.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  // Node's URL.createObjectURL only takes Node's own Blob; jsdom hands out
  // its own. Image previews and CSV downloads just need an address.
  URL.createObjectURL = () => 'blob:mock'
  URL.revokeObjectURL = () => {}

  return dom
}

/**
 * Make "today" this date (local noon) for `new Date()` and `Date.now()`. The
 * clock still runs, so timers and MUI transitions behave; only the day moves.
 */
export function freezeToday(isoDate: string) {
  const RealDate = Date
  const offset = new RealDate(`${isoDate}T12:00:00`).getTime() - RealDate.now()
  class TestDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length) super(...(args as [number]))
      else super(RealDate.now() + offset)
    }
    static now() {
      return RealDate.now() + offset
    }
  }
  globalThis.Date = TestDate as DateConstructor
}

// ---------------------------------------------------------------------------
// Reporter
// ---------------------------------------------------------------------------

export function reporter() {
  let failed = 0
  return {
    check(name: string, ok: unknown, extra: unknown = '') {
      console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : ` — ${String(extra)}`}`)
      if (!ok) failed++
    },
    done: () => process.exit(failed ? 1 : 0),
  }
}

// ---------------------------------------------------------------------------
// Driving the page
// ---------------------------------------------------------------------------

const doc = () => (globalThis as unknown as { document: Document }).document
const win = () => (globalThis as unknown as { window: Window & typeof globalThis }).window

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Whether the router has yet to show an address it was asked for; `mountApp` sets it.
let navigating = () => false
export const watchNavigation = (pending: () => boolean) => {
  navigating = pending
}

/**
 * Let effects, mock queries and MUI transitions settle: wait `ms`, then until
 * the page shows the address it was sent to (filters live there, and the
 * router commits it as a transition: late on a slow machine) and no spinner or
 * loading bar is left (pages show one while they fetch), up to 3s.
 */
export async function settle(ms = 30) {
  await sleep(ms)
  // What ends "at once" does so on timers of its own, late on a slow machine.
  for (let i = 0; i < 3; i++) await sleep(0)
  // Indeterminate only: a determinate bar (a leave balance) is content, not loading.
  const loading = () =>
    doc().querySelector('.MuiLinearProgress-indeterminate, .MuiCircularProgress-indeterminate')
  for (let waited = 0; waited < 3000 && (navigating() || loading()); waited += 20) await sleep(20)
}

/**
 * Wait until `condition` holds, e.g. for a change the router makes. It returns
 * as soon as it does; `ms` is only when to give up, long for CI's slow machine.
 */
export async function waitFor(condition: () => unknown, ms = 10000) {
  for (let waited = 0; waited < ms && !condition(); waited += 20) await sleep(20)
  return !!condition()
}

export const text = () => doc().body.textContent ?? ''

/** Buttons, by their visible text or aria-label, optionally within `root`. */
export function buttons(name: string, root: ParentNode = doc()) {
  return [...root.querySelectorAll<HTMLElement>('button, [role="button"], a.MuiButton-root')].filter(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  )
}
export const button = (name: string, root?: ParentNode) => buttons(name, root)[0]

/** The open dialog (MUI renders it in a portal at the end of body). */
export const dialog = () => [...doc().querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ?? null

/** The table body row that contains this text. */
export const row = (contains: string) =>
  [...doc().querySelectorAll<HTMLTableRowElement>('tbody tr')].find((r) => r.textContent?.includes(contains))

/** A labelled checkbox (MUI FormControlLabel). */
export const checkbox = (label: string) =>
  [...doc().querySelectorAll('.MuiFormControlLabel-root')]
    .find((l) => l.textContent?.trim() === label)
    ?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null

export async function click(el: Element | null | undefined) {
  if (!el) throw new Error('click: element not found')
  el.dispatchEvent(new (win().MouseEvent)('click', { bubbles: true, cancelable: true }))
  await settle()
}

/** The form control wrapping the field with this label (required `*` ignored). */
export function field(label: string, root: ParentNode = doc()) {
  // Select labels are not <label> elements in MUI 9, so match on the class.
  const labelEl = [...root.querySelectorAll('.MuiFormLabel-root')].find(
    (l) => l.textContent?.replace(/[\s* ]+$/, '').trim() === label,
  )
  return labelEl?.closest('.MuiFormControl-root') ?? null
}

/** Type into a text field — found by label, or by placeholder — the way React sees a keystroke. */
export async function type(labelOrPlaceholder: string, value: string, root: ParentNode = doc()) {
  const input =
    field(labelOrPlaceholder, root)?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea') ??
    [...root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].find(
      (i) => i.placeholder === labelOrPlaceholder,
    )
  if (!input) throw new Error(`type: no field labelled "${labelOrPlaceholder}"`)
  const proto = input instanceof win().HTMLTextAreaElement ? win().HTMLTextAreaElement : win().HTMLInputElement
  Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new (win().Event)('input', { bubbles: true }))
  await settle(0)
}

/** Open an MUI select by its label and pick the option with this text. */
export async function choose(label: string, option: string, root: ParentNode = doc()) {
  const combo = field(label, root)?.querySelector('[role="combobox"]')
  if (!combo) throw new Error(`choose: no select labelled "${label}"`)
  combo.dispatchEvent(new (win().MouseEvent)('mousedown', { bubbles: true, button: 0 }))
  await settle()
  await click(options().find((o) => o.textContent?.trim() === option))
}

/** The options of whichever select or autocomplete is open. */
export const options = () => [...doc().querySelectorAll('[role="option"]')]

/** The current value shown by an MUI select or text field. */
export function valueOf(label: string) {
  const f = field(label)
  return f?.querySelector('input:not([aria-hidden])')?.getAttribute('value') ??
    (f?.querySelector('input') as HTMLInputElement | null)?.value ?? null
}

/** Pick a file in the (hidden) file input. */
export async function pickFile(file: File, label?: string, root: ParentNode = doc()) {
  const input = root.querySelector<HTMLInputElement>(label ? `input[type="file"][aria-label="${label}"]` : 'input[type="file"]')
  if (!input) throw new Error(`pickFile: no file input${label ? ` labelled "${label}"` : ''}`)
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new (win().Event)('change', { bubbles: true }))
  await settle()
}

/** The nav drawer's links, by label. */
export const navLabels = () =>
  [...doc().querySelectorAll('.MuiDrawer-root .MuiListItemText-primary')].map((n) => n.textContent)

// ---------------------------------------------------------------------------
// Elevance Work additions
// ---------------------------------------------------------------------------

/** An input or control by its aria-label (fields without a visible label). */
export const labelled = <T extends Element = HTMLInputElement>(label: string, root: ParentNode = doc()) =>
  root.querySelector<T & Element>(`[aria-label="${label}"]`)

/** Type into an input found by aria-label. */
export async function typeInto(label: string, value: string, root: ParentNode = doc()) {
  const input = labelled<HTMLInputElement>(label, root)
  if (!input) throw new Error(`typeInto: nothing labelled "${label}"`)
  const proto = input instanceof win().HTMLTextAreaElement ? win().HTMLTextAreaElement : win().HTMLInputElement
  Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new (win().Event)('input', { bubbles: true }))
  await settle(0)
}

/** Submit the form an element is in (Enter in a one-field form). */
export async function submit(el: Element | null | undefined) {
  const form = el?.closest('form')
  if (!form) throw new Error('submit: no form')
  form.dispatchEvent(new (win().Event)('submit', { bubbles: true, cancelable: true }))
  await settle()
}

/** The menu item (role=menuitem or option) with this text, in whatever menu is open. */
export const menuItem = (label: string) =>
  [...doc().querySelectorAll<HTMLElement>('[role="menuitem"], [role="option"]')].find((m) => m.textContent?.trim() === label)

/** Let the lazily loaded chunks (issue dialog, editor) arrive. */
export async function settleLazy() {
  for (let i = 0; i < 5; i++) await settle(60)
}

/** Put HTML into the TipTap editor labelled `label`, the way TipTap exposes it. */
export async function write(label: string, html: string, root: ParentNode = doc()) {
  const el = root.querySelector(`.ProseMirror[aria-label="${label}"]`) as (Element & { editor?: { commands: { setContent(c: string, o?: unknown): void } } }) | null
  if (!el?.editor) throw new Error(`write: no editor labelled "${label}"`)
  el.editor.commands.setContent(html, { emitUpdate: true })
  await settle()
}

/** Open an MUI select found by its input's aria-label and pick the option with this text. */
export async function chooseLabelled(label: string, option: string, root: ParentNode = doc()) {
  const combo = labelled(label, root)?.closest('.MuiInputBase-root')?.querySelector('[role="combobox"]')
  if (!combo) throw new Error(`chooseLabelled: no select labelled "${label}"`)
  combo.dispatchEvent(new (win().MouseEvent)('mousedown', { bubbles: true, button: 0 }))
  await settle()
  await click(options().find((o) => o.textContent?.trim() === option))
}

/**
 * Drag a row of a `ReorderList` by its handle, from the keyboard: lift it, move
 * it `by` rows (down, or up if negative), then drop it (or `cancel` with Esc).
 * jsdom has no layout, so while it moves the rows measure as a stack.
 */
export async function dragRow(name: string, by: number, { cancel = false, root = doc() as ParentNode } = {}) {
  const handle = labelled<HTMLElement>(`Reorder ${name}`, root)
  const list = handle?.closest('[data-reorder-row]')?.parentElement
  if (!handle || !list) throw new Error(`dragRow: no handle for "${name}"`)
  const height = 40
  const proto = win().Element.prototype
  const measure = proto.getBoundingClientRect
  const rect = (top: number, h: number) => ({ x: 0, y: top, top, left: 0, right: 400, bottom: top + h, width: 400, height: h, toJSON() {} }) as DOMRect
  proto.getBoundingClientRect = function (this: Element) {
    const rows = [...list.querySelectorAll('[data-reorder-row]')]
    if (this === list) return rect(0, rows.length * height)
    const i = rows.indexOf(this)
    return i < 0 ? measure.call(this) : rect(i * height, height)
  }
  const press = async (code: string) => {
    handle.dispatchEvent(new (win().KeyboardEvent)('keydown', { key: code === 'Space' ? ' ' : code, code, bubbles: true, cancelable: true }))
    await settle(60)
  }
  try {
    handle.focus()
    await press('Space')
    for (let i = 0; i < Math.abs(by); i++) await press(by > 0 ? 'ArrowDown' : 'ArrowUp')
    await press(cancel ? 'Escape' : 'Space')
  } finally {
    proto.getBoundingClientRect = measure
  }
}
