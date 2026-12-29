// Web links on an issue: making sense of what was typed or pasted, what a
// link is called, and asking the `link-preview` Edge Function for the page's
// title and icon.
import { supabase } from './supabase'
import type { WebLink } from './types'

/** Mirrors the title's limit on issue_web_links. */
export const MAX_LINK_TITLE = 200
const MAX_URL = 2048

/** The web address in this text (https:// may be left off), or null if it isn't one. */
export function readUrl(text: string): string | null {
  const typed = text.trim()
  if (!typed || /\s/.test(typed)) return null
  const scheme = /^[a-z][a-z\d+.-]*:\/\//i.test(typed)
  try {
    const url = new URL(scheme ? typed : `https://${typed}`)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    // Without a scheme only a name with a dot is taken for a site ("example.com", not "todo" or "mailto:a@b.c").
    if (!scheme && (url.username || !/\.[a-z\d-]{2,}$/i.test(url.hostname))) return null
    return url.href.length <= MAX_URL ? url.href : null
  } catch {
    return null
  }
}

/** The site a link goes to, as people say it. */
export function siteOf(url: string) {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** An address without the parts nobody reads: what a link with no title is called. */
export function shortUrl(url: string) {
  try {
    const { pathname, search } = new URL(url)
    let path = pathname + search
    try {
      path = decodeURI(path)
    } catch {
      // Not UTF-8: left as it is.
    }
    return siteOf(url) + path.replace(/\/$/, '')
  } catch {
    return url
  }
}

export const linkName = (link: Pick<WebLink, 'title' | 'url'>) => link.title || shortUrl(link.url)

export interface LinkPreview {
  title: string | null
  icon: string | null
}

const NOTHING: LinkPreview = { title: null, icon: null }

/** The page's title and icon, as far as they could be found out; a link is fine without either. */
export async function previewLink(url: string): Promise<LinkPreview> {
  try {
    const { data, error } = await supabase.functions.invoke('link-preview', { body: { url } })
    if (error || !data) return NOTHING
    const { title, icon } = data as Partial<LinkPreview>
    return { title: title?.slice(0, MAX_LINK_TITLE) || null, icon: icon || null }
  } catch {
    return NOTHING
  }
}
