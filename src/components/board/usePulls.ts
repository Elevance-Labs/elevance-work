import { useEffect, useMemo, useState } from 'react'
import { leadingPull } from '../../lib/devLinks'
import { fetchByIds } from '../../lib/paging'
import { supabase } from '../../lib/supabase'
import type { DevLink, Issue } from '../../lib/types'

/**
 * The pull request each issue's card shows, by issue. An extra: read after
 * the issues, whenever which ones they are changes, and simply not shown if
 * it can't be. Nothing is read with Development off (`on`).
 */
export function usePulls(issues: Issue[] | null, on: boolean): Map<string, DevLink> {
  const [links, setLinks] = useState<DevLink[]>([])
  const ids = on ? (issues ?? []).map((i) => i.id).sort().join() : ''
  useEffect(() => {
    if (!ids) return
    let current = true
    fetchByIds<DevLink>(ids.split(','), (group, from, to) =>
      supabase.from('issue_dev_links').select('*').eq('kind', 'pull_request').in('issue_id', group).order('id').range(from, to))
      .then(({ data }) => {
        if (current && data) setLinks(data)
      })
    return () => {
      current = false
    }
  }, [ids])
  return useMemo(() => {
    const byIssue = new Map<string, DevLink[]>()
    for (const l of on ? links : []) byIssue.set(l.issue_id, [...(byIssue.get(l.issue_id) ?? []), l])
    return new Map([...byIssue].map(([id, all]) => [id, leadingPull(all)!]))
  }, [links, on])
}
