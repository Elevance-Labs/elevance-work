// GitHub's pull requests, branches and commits that name an issue's key
// (recorded by the `github` Edge Function, one row per thing per issue), as
// the issue, the board and a project's Development tab show them.
import type { DevLink, Issue, PullRequestState } from './types'

const ORDER = { pull_request: 0, branch: 1, commit: 2 } as const
const PULL_ORDER: Record<PullRequestState, number> = { open: 0, draft: 1, merged: 2, closed: 3 }

const newest = (a: DevLink, b: DevLink) => b.happened_at.localeCompare(a.happened_at)

/** Pull requests, then branches, then commits; newest first within each. */
export function sortDevLinks(links: DevLink[]) {
  return [...links].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || newest(a, b))
}

/** The pull request that says where an issue's code stands: an open one, else a draft, merged, closed; the newest of those. */
export function leadingPull(links: DevLink[]): DevLink | null {
  const rank = (l: DevLink) => PULL_ORDER[l.state ?? 'closed']
  return links.filter((l) => l.kind === 'pull_request').sort((a, b) => rank(a) - rank(b) || newest(a, b))[0] ?? null
}

/** A branch name that links itself to the issue: `web-12-fix-the-footer`. */
export function branchExample(key: string, title: string) {
  const words = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9\s-]/g, '').split(/[\s-]+/).filter(Boolean).slice(0, 4)
  return [key.toLowerCase(), ...words].join('-').slice(0, 48).replace(/-+$/, '')
}

// ---------------- the project's Development tab ----------------

export type DevIssue = Pick<Issue, 'id' | 'key' | 'title' | 'type_id' | 'place' | 'status_id'>
export type DevLinkWithIssue = DevLink & { issue: DevIssue }
/** One thing on GitHub, with every issue it names. */
export type DevEntry = DevLink & { issues: DevIssue[] }

export interface DevFilter {
  q: string
  repo: string
  author: string
}

/** One entry per pull request, branch or commit, newest first. */
export function devEntries(rows: DevLinkWithIssue[]): DevEntry[] {
  const found = new Map<string, DevEntry>()
  for (const { issue, ...link } of rows) {
    const id = JSON.stringify([link.kind, link.repo, link.ref])
    const entry = found.get(id)
    if (entry) entry.issues.push(issue)
    else found.set(id, { ...link, issues: [issue] })
  }
  return [...found.values()].sort(newest)
}

export function matchesDev(entry: DevEntry, { q, repo, author }: DevFilter) {
  if (repo && entry.repo !== repo) return false
  if (author && entry.author !== author) return false
  const number = entry.kind === 'pull_request' ? `#${entry.ref}` : entry.ref
  const hay = [number, entry.title, entry.branch ?? '', ...entry.issues.flatMap((i) => [i.key, i.title])].join('\n').toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word))
}

/** The tab's sections: open pull requests, finished ones, branches no pull request has come from, commits. */
export function devSections(entries: DevEntry[]) {
  const pulls = entries.filter((e) => e.kind === 'pull_request')
  const from = new Set(pulls.map((p) => JSON.stringify([p.repo, p.branch])))
  const isOpen = (e: DevEntry) => e.state === 'open' || e.state === 'draft'
  return {
    open: pulls.filter(isOpen),
    finished: pulls.filter((p) => !isOpen(p)),
    branches: entries.filter((e) => e.kind === 'branch' && !from.has(JSON.stringify([e.repo, e.ref]))),
    commits: entries.filter((e) => e.kind === 'commit'),
  }
}
