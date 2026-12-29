// An app asking to be connected (ChatGPT, Claude): Supabase Auth's OAuth
// server sends the person here with `?authorization_id=`, and pages/Authorize
// asks them. The id is taken out of the address as the page loads and kept
// for this tab, so that it survives signing in with Google first.

const PARAM = 'authorization_id'
const KEY = 'el-work.authorization'

/** Takes an app's request from the address, if there is one. Once, at load. */
export function takeAuthorization() {
  const url = new URL(window.location.href)
  const id = url.searchParams.get(PARAM)
  if (id === null) return
  url.searchParams.delete(PARAM)
  window.history.replaceState(window.history.state, '', url)
  try {
    if (/^[\w-]{1,200}$/.test(id)) window.sessionStorage.setItem(KEY, id)
  } catch {
    // No storage in this browser: the app can only be asked to try again.
  }
}

/** The request waiting for an answer in this tab. */
export function pendingAuthorization(): string | null {
  try {
    return window.sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function clearAuthorization() {
  try {
    window.sessionStorage.removeItem(KEY)
  } catch {
    // Nothing was kept.
  }
}

export interface Destination {
  /** Where the answer goes, as a person can check it. */
  host: string
  /** A place we know the app by, or this computer. */
  known: boolean
}

const KNOWN = ['chatgpt.com', 'chat.openai.com', 'claude.ai', 'claude.com']

/**
 * Where an app's answer would go. Anyone can register an app under any name,
 * so this, not the name, is what tells ChatGPT from someone calling itself
 * that. Null: an address nothing may be sent to.
 */
export function destination(redirect: string): Destination | null {
  let url: URL
  try {
    url = new URL(redirect)
  } catch {
    return null
  }
  if (/^(javascript|data|vbscript|blob|file|about):$/.test(url.protocol)) return null
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (local) return { host: 'this computer', known: true }
  if (url.protocol === 'http:') return null
  // An installed app's own address (cursor://…).
  if (url.protocol !== 'https:') return { host: url.protocol.replace(/:$/, ''), known: false }
  return { host: url.hostname, known: KNOWN.includes(url.hostname) }
}

/** Sends the person back to the app with the answer. False: it isn't a safe address. */
export function returnTo(redirect: string): boolean {
  if (!destination(redirect)) return false
  clearAuthorization()
  window.location.assign(redirect)
  return true
}
