// Sending work back to Triage or the Worklog takes its status away
// (issues_guard): asked first when it had been started. Used wherever an
// issue is moved: the worklog, the board, a cycle, the issue itself.
import { useState } from 'react'
import { PLACE_LABELS } from '../../lib/constants'
import { waitsIn } from '../../lib/issues'
import type { Issue, IssuePlace } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { ConfirmDialog } from '../common'

interface Asked {
  started: Issue[]
  place: IssuePlace
  go: () => void
}

/** `ask` runs the move, first confirming it if started work would lose its status (true: it's asking); `dialog` goes on the page. */
export function useUnplanning() {
  const { statusById } = useWorkspace()
  const [asked, setAsked] = useState<Asked | null>(null)

  function ask(issues: Issue[], place: IssuePlace, go: () => void) {
    const started = waitsIn(place)
      ? issues.filter((i) => !waitsIn(i.place) && statusById(i.status_id)?.category === 'in_progress')
      : []
    if (started.length) setAsked({ started, place, go })
    else go()
    return started.length > 0
  }

  const one = asked?.started.length === 1 ? asked.started[0] : null
  const place = asked ? PLACE_LABELS[asked.place] : ''
  const dialog = (
    <ConfirmDialog open={!!asked} confirmLabel={`Move to ${place}`}
      title={one ? `Move ${one.key} to ${place}?` : `Move started work to ${place}?`}
      message={one
        ? `It’s ${statusById(one.status_id)?.name}. It loses that status, and starts again from the beginning when it’s next planned. Its history stays.`
        : `${asked?.started.length} of these issues have been started. They lose their status, and start again from the beginning when they’re next planned. Their history stays.`}
      onConfirm={() => {
        asked?.go()
        setAsked(null)
      }}
      onClose={() => setAsked(null)} />
  )
  return { ask, dialog }
}
