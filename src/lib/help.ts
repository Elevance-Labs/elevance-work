// The Help Center's guides (src/help/guides, one Markdown file each): reading
// a file into sections, its address (`?help=<guide>.<section>`), and search.
// How to write one: src/help/README.md.
import { matchesWords } from './search'

/** Topics, in the order they're listed. A guide's `topic` is one of these. */
export const HELP_TOPICS = ['Apps and APIs']

/** `?help=home`: no guide, the list of them. */
export const HELP_HOME = 'home'

export type HelpBlock =
  | { kind: 'text'; markdown: string }
  | { kind: 'code'; label: string; code: string }
  | { kind: 'image'; file: string; alt: string; width: number; height: number }

export interface HelpSection {
  /** Its part of the address; empty for what comes before the first heading. */
  id: string
  heading: string
  blocks: HelpBlock[]
  /** Its words, without the Markdown. */
  text: string
}

export interface HelpGuide {
  slug: string
  title: string
  topic: string
  order: number
  summary: string
  keywords: string
  sections: HelpSection[]
}

const slugOf = (heading: string) => heading.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Markdown as the words a person sees, on one line. */
const plain = (markdown: string) => markdown
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s*\|?[\s:|-]+\|\s*$/gm, '')
  .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
  .replace(/[*`|]/g, ' ')
  .replace(/\s+/g, ' ')
  .replace(/ ([.,:;)])/g, '$1')
  .trim()

const IMAGE = /^!\[([^\]]*)\]\((\S+) "(\d+)x(\d+)"\)$/

function blocksOf(lines: string[]): HelpBlock[] {
  const out: HelpBlock[] = []
  let words: string[] = []
  const flush = () => {
    const markdown = words.join('\n').trim()
    if (markdown) out.push({ kind: 'text', markdown })
    words = []
  }
  for (let i = 0; i < lines.length; i++) {
    const image = IMAGE.exec(lines[i].trim())
    if (lines[i].startsWith('```')) {
      flush()
      const label = lines[i].slice(3).trim()
      const code: string[] = []
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i])
      out.push({ kind: 'code', label: label || 'Example', code: code.join('\n') })
    } else if (image) {
      flush()
      out.push({ kind: 'image', alt: image[1], file: image[2], width: Number(image[3]), height: Number(image[4]) })
    } else words.push(lines[i])
  }
  flush()
  return out
}

const textOf = (blocks: HelpBlock[]) =>
  blocks.map((b) => (b.kind === 'text' ? plain(b.markdown) : b.kind === 'code' ? `${b.label} ${b.code.replace(/\s+/g, ' ')}` : '')).filter(Boolean).join(' ')

/** A guide from its file. `values` fill its `{{name}}`s: addresses that depend on the build. */
export function parseGuide(slug: string, file: string, values: Record<string, string> = {}): HelpGuide {
  const [, head = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(file.replace(/\r\n/g, '\n')) ?? []
  const meta = Object.fromEntries(head.split('\n').map((l) => {
    const at = l.indexOf(':')
    return [l.slice(0, at).trim(), l.slice(at + 1).trim()]
  }))
  const parts: { heading: string; lines: string[] }[] = [{ heading: '', lines: [] }]
  let fenced = false
  for (const line of body.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => values[name] ?? whole).split('\n')) {
    if (line.startsWith('```')) fenced = !fenced
    if (!fenced && line.startsWith('## ')) parts.push({ heading: line.slice(3).trim(), lines: [] })
    else parts[parts.length - 1].lines.push(line)
  }
  return {
    slug, title: meta.title ?? '', topic: meta.topic ?? '', order: Number(meta.order ?? 0), summary: meta.summary ?? '', keywords: meta.keywords ?? '',
    sections: parts.map(({ heading, lines }) => {
      const blocks = blocksOf(lines)
      return { id: slugOf(heading), heading, blocks, text: textOf(blocks) }
    }).filter((s) => s.heading || s.blocks.length),
  }
}

/** By topic, then each guide's own order. */
export function sortGuides(guides: HelpGuide[]) {
  return [...guides].sort((a, b) => HELP_TOPICS.indexOf(a.topic) - HELP_TOPICS.indexOf(b.topic) || a.order - b.order || a.title.localeCompare(b.title))
}

export function guidesByTopic(guides: HelpGuide[]) {
  return HELP_TOPICS.map((topic) => ({ topic, guides: guides.filter((g) => g.topic === topic) })).filter((t) => t.guides.length)
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

/** `?help=`'s value for a guide, or one of its sections. */
export const helpParam = (slug: string, section = '') => (section ? `${slug}.${section}` : slug)

export function parseHelpParam(value: string) {
  const [slug, section = ''] = value.split('.')
  return { slug, section }
}

/** A search string with the help open at this place, or (null) closed; the rest kept. */
export function withHelp(search: string, value: string | null) {
  const params = new URLSearchParams(search)
  if (value === null) params.delete('help')
  else params.set('help', value)
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

/** The router address to share: the guide over Home, not over whatever page you were on. */
export const helpHref = (value: string) => `#/dashboard?help=${encodeURIComponent(value)}`

// A guide's links: `guide:<slug>` (or `guide:<slug>.<section>`) opens another
// guide, `open:<what>` a dialog of the app. They pass through the Markdown and
// the sanitiser, which let only web addresses by, as ones that go nowhere.
const IN_APP = /<a href="https:\/\/(guide|open)\.invalid\/([\w.-]+)"[^>]*>/g

export const hideAppLinks = (markdown: string) => markdown.replace(/\]\((guide|open):([\w.-]+)\)/g, '](https://$1.invalid/$2)')
export const showAppLinks = (html: string) => html.replace(IN_APP, (_, kind: string, to: string) =>
  `<a href="${kind === 'guide' ? helpHref(to) : '#'}" data-help-${kind}="${to}">`)

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface HelpHit {
  guide: HelpGuide
  /** The section it's in; null: the guide itself. */
  section: HelpSection | null
  snippet: string
}

const SECTIONS_EACH = 3
const SNIPPET = 140

const wordsOf = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean)

/** The part of a text around the first word found. */
export function snippetOf(text: string, q: string) {
  const lower = text.toLowerCase()
  const found = wordsOf(q).map((w) => lower.indexOf(w)).filter((at) => at >= 0)
  if (text.length <= SNIPPET) return text
  const near = Math.max(0, (found.length ? Math.min(...found) : 0) - 40)
  const from = near === 0 ? 0 : text.indexOf(' ', near) + 1
  const cut = text.slice(from, from + SNIPPET)
  const more = from + SNIPPET < text.length
  return `${from ? '… ' : ''}${more ? cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)) : cut}${more ? ' …' : ''}`
}

/** Guides by what they're about: their titles, topics and keywords (Cmd/Ctrl+S). */
export const findGuides = (guides: HelpGuide[], q: string, limit = 5) =>
  guides.filter((g) => matchesWords(q, g.title, g.topic, g.keywords)).slice(0, limit)

/** Everything the guides say: titles first, then headings, then what a guide is about, then the text. */
export function searchHelp(guides: HelpGuide[], q: string): HelpHit[] {
  if (!wordsOf(q).length) return []
  const hits: (HelpHit & { score: number })[] = []
  for (const guide of guides) {
    const before = hits.length
    if (matchesWords(q, guide.title)) hits.push({ guide, section: null, snippet: guide.summary, score: 0 })
    else if (matchesWords(q, guide.title, guide.topic, guide.summary, guide.keywords)) hits.push({ guide, section: null, snippet: guide.summary, score: 2 })
    // What comes before the first heading is the guide's own address, listed once.
    const titled = hits.length > before
    const sections = guide.sections.filter((s) => (s.id || !titled) && matchesWords(q, s.heading, s.text))
      .map((section) => ({ guide, section, snippet: snippetOf(section.text, q), score: matchesWords(q, section.heading) ? 1 : 3 }))
      .sort((a, b) => a.score - b.score)
    hits.push(...sections.slice(0, SECTIONS_EACH))
    // Its words, but in no one section.
    if (hits.length === before && matchesWords(q, guide.title, guide.keywords, ...guide.sections.flatMap((s) => [s.heading, s.text]))) {
      hits.push({ guide, section: null, snippet: guide.summary, score: 4 })
    }
  }
  return hits.sort((a, b) => a.score - b.score).map(({ guide, section, snippet }) => ({ guide, section, snippet }))
}

/** A text in pieces, the words searched for marked. */
export function markWords(text: string, q: string): { text: string; hit: boolean }[] {
  const words = wordsOf(q).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!words.length) return [{ text, hit: false }]
  return text.split(new RegExp(`(${words.join('|')})`, 'gi')).map((t, i) => ({ text: t, hit: i % 2 === 1 })).filter((p) => p.text)
}
