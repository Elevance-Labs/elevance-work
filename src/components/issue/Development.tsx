// An issue's Development: the pull requests, branches and commits on GitHub
// that name its key. Recorded by the `github` Edge Function from GitHub's
// webhook; here they are only read. Until there is a pull request it offers
// the key to copy, and says where to put it.
import { useState } from 'react'
import { Button, Stack, Typography } from '@mui/material'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { sortDevLinks } from '../../lib/devLinks'
import type { DevLink, Issue } from '../../lib/types'
import { Section } from '../common'
import { CopyKey, DevLinkRow, LinkingHelp } from '../DevLinkBits'

// A long history is summed up rather than listed: the pull request is the way in.
const MAX_COMMITS = 5

export default function Development({ issue, links }: { issue: Pick<Issue, 'key' | 'title'>; links: DevLink[] }) {
  // Folded: beside the issue's fields there is room for what they're part of, not each one.
  const [open, setOpen] = useState(false)
  const sorted = sortDevLinks(links)
  const commits = sorted.filter((l) => l.kind === 'commit')
  const hasPull = sorted.some((l) => l.kind === 'pull_request')
  const earlier = commits.length - MAX_COMMITS
  return (
    <Section title="Development" action={!hasPull && <CopyKey issueKey={issue.key} />}>
      <Stack spacing={1.25} data-development>
        {sorted.filter((l) => l.kind !== 'commit').map((l) => <DevLinkRow key={l.id} link={l} />)}
        {commits.length > 0 && (
          <Button size="small" color="inherit" aria-expanded={open} onClick={() => setOpen((o) => !o)}
            endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ alignSelf: 'flex-start', color: 'text.secondary', ml: -0.5 }}>
            {commits.length} commit{commits.length === 1 ? '' : 's'}
          </Button>
        )}
        {open && commits.slice(0, MAX_COMMITS).map((l) => <DevLinkRow key={l.id} link={l} />)}
        {open && earlier > 0 && (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            and {earlier} earlier commit{earlier === 1 ? '' : 's'}
          </Typography>
        )}
        {!hasPull && <LinkingHelp issueKey={issue.key} title={issue.title} />}
      </Stack>
    </Section>
  )
}
