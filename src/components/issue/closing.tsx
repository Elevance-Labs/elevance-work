// Nothing flagged, or with sub-tasks still open, is closed (issues_guard):
// closing it says what's in the way, to clear right there, and closes it once
// nothing is (./ClosingDialog). Used wherever a status is given: the board, a
// cycle, the worklog, the issue itself.
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { ISSUE_COLUMNS, byRank, isDone } from '../../lib/issues'
import { closingNeeds } from '../../lib/workflow'
import type { Issue } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import ClosingDialog, { type Asked, type Held } from './ClosingDialog'

/**
 * `ask` gives issues a status, first asking to clear what keeps any of them
 * from being closed, when it's a done one; `dialog` goes on the page.
 * `childrenOf`: an issue's children, as the page has them. `onChanged`: a flag
 * was removed or a sub-task closed from the dialog (also announced by
 * emitIssueChange).
 */
export function useClosing(childrenOf: (issue: Issue) => Issue[], onChanged?: () => void) {
  const { statusById, statusesOf, typeById } = useWorkspace()
  const [asked, setAsked] = useState<Asked | null>(null)

  async function ask(issues: Issue[], statusId: string, go: () => void) {
    const done = (i: Issue) => isDone(i, statusesOf(i.project_id))
    const closing = statusById(statusId)?.category === 'done' ? issues.filter((i) => !done(i)) : []
    const heldOf = (rows: Held[]) => rows
      .map(({ issue, subtasks }) => ({ issue, subtasks: subtasks.filter((s) => !done(s)) }))
      .filter(({ issue, subtasks }) => closingNeeds(!!issue.flag_reason, subtasks.length))
    let held = heldOf(closing.map((issue) => ({
      issue,
      subtasks: childrenOf(issue).filter((c) => typeById(c.type_id)?.level === 'subtask').sort(byRank),
    })))
    if (!held.length) return go()
    // The page may be behind: read again before saying no.
    const { data } = await supabase.from('issues').select(ISSUE_COLUMNS).in('id', held.flatMap((h) => [h.issue.id, ...h.subtasks.map((s) => s.id)]))
    const now = new Map(((data ?? []) as unknown as Issue[]).map((i) => [i.id, i]))
    const fresh = (i: Issue) => now.get(i.id) ?? i
    held = heldOf(held.map((h) => ({ issue: fresh(h.issue), subtasks: h.subtasks.map(fresh) })))
    if (!held.length) return go()
    setAsked({ held, closing, go })
  }

  const dialog = asked && <ClosingDialog asked={asked} onChanged={onChanged} onClose={() => setAsked(null)} />
  return { ask, dialog }
}
