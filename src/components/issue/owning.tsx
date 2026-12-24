// Work on the Board or in a cycle has an owner (issues_guard): planning
// something without one asks who it is, and moves it as theirs. Used
// wherever issues are moved from a menu or by dragging; the issue's own
// Move… dialog asks in place.
import { useMemo, useState } from 'react'
import { Typography } from '@mui/material'
import { needsOwner } from '../../lib/cycles'
import { assignable } from '../../lib/permissions'
import type { Issue, Project } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { useProjectMeta } from '../../workspace/useProjectMeta'
import { FormDialog } from '../common'
import { PersonPicker } from '../pickers'

/** What to add to an issue's move: its new owner, when it had none. */
export type WithOwner = (issue: Issue) => Partial<Issue>

interface Asked {
  ownerless: Issue[]
  total: number
  go: (withOwner: WithOwner) => void
}

/** Whoever may own or be assigned a project's issues. */
export function useAssignable(project: Project) {
  const { profiles } = useWorkspace()
  const meta = useProjectMeta(project.id)
  return useMemo(() => (meta ? assignable(project, profiles, meta.members) : []), [project, profiles, meta])
}

/** `ask` runs the move, first asking who owns what goes to the Board or a cycle without an owner; `dialog` goes on the page. */
export function useOwning(project: Project) {
  const people = useAssignable(project)
  const [asked, setAsked] = useState<Asked | null>(null)
  const [owner, setOwner] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function ask(issues: Issue[], to: Pick<Issue, 'place' | 'cycle_id'>, go: Asked['go']) {
    const ownerless = issues.filter((i) => needsOwner(i, to))
    if (!ownerless.length) return go(() => ({}))
    setOwner(null)
    setError(null)
    setAsked({ ownerless, total: issues.length, go })
  }

  const n = asked?.ownerless.length ?? 0
  const dialog = asked && (
    <FormDialog open title={n === 1 ? `Who owns ${asked.ownerless[0].key}?` : `Who owns these ${n} issues?`} submitLabel="Move" maxWidth="xs" error={error}
      onSubmit={() => {
        if (!owner) return setError('Choose an owner.')
        setAsked(null)
        asked.go((i) => (i.assignee_id ? {} : { assignee_id: owner }))
      }}
      onClose={() => setAsked(null)}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        Work on the Board or in a cycle needs an owner.
        {asked.total > n ? ` ${n} of the ${asked.total} ${n === 1 ? 'has' : 'have'} none; the rest keep theirs.` : ''}
      </Typography>
      <PersonPicker label="Owner" value={owner} options={people} noneLabel="No owner" required autoFocus onChange={setOwner} />
    </FormDialog>
  )
  return { ask, dialog }
}
