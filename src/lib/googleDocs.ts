// Google files a project links to: making sense of a pasted link, the framed
// preview Google allows, and Google's own "new file" pages (the app never
// makes or stores the files; they stay in each person's Google Drive).
import type { DocType } from './types'

export type CreatableDocType = 'document' | 'spreadsheet' | 'presentation'

/** Google's page that makes a new, empty file of this kind for whoever opens it. */
export const NEW_DOC_URL: Record<CreatableDocType, string> = {
  document: 'https://docs.google.com/document/create',
  spreadsheet: 'https://docs.google.com/spreadsheets/create',
  presentation: 'https://docs.google.com/presentation/create',
}

/** What kind of Google file a link points at, or null if it isn't one. */
export function docTypeFromUrl(url: string): DocType | null {
  let u: URL
  try {
    u = new URL(url.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:') return null
  const path = u.pathname
  if (u.hostname === 'docs.google.com') {
    if (path.startsWith('/document/')) return 'document'
    if (path.startsWith('/spreadsheets/')) return 'spreadsheet'
    if (path.startsWith('/presentation/')) return 'presentation'
    if (path.startsWith('/forms/')) return 'form'
    if (path.startsWith('/drawings/')) return 'drawing'
    return 'file'
  }
  if (u.hostname === 'drive.google.com') return path.includes('/folders/') ? 'folder' : 'file'
  if (['sheets.google.com', 'slides.google.com', 'forms.google.com'].includes(u.hostname)) return 'file'
  return null
}

/**
 * The read-only view Google lets other sites frame (/preview), for the
 * kinds that have one; null for folders and the rest.
 */
export function embedUrl(url: string) {
  const type = docTypeFromUrl(url)
  if (!type || type === 'folder' || type === 'form') return null
  const m = /^(https:\/\/(?:docs|drive)\.google\.com\/(?:document|spreadsheets|presentation|drawings|file)\/d\/[\w-]+)/.exec(url)
  return m ? `${m[1]}/preview` : null
}
