// An issue's Development: the pull requests, branches and commits on GitHub
// that name its key. Recorded by the `github` Edge Function from GitHub's
// webhook; here they are only read. A card under the issue's fields: folded
// while there is nothing, open once there is. Until there is a pull request
// it offers the key to copy, and says (opened) where to put it.
import { useId, useState } from 'react'
import { Button, Box, Collapse, IconButton, Paper, Stack, Typography } from '@mui/material'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { sortDevLinks } from '../../lib/devLinks'
import type { DevLink, Issue } from '../../lib/types'
import { CopyKey, DevLinkRow, LinkingHelp } from '../DevLinkBits'

// A long history is summed up rather than listed: the pull request is the way in.
const MAX_COMMITS = 5

export default function Development({ issue, links }: { issue: Pick<Issue, 'key' | 'title'>; links: DevLink[] }) {
  const id = useId()
  // As the person left it, else by whether there is something to see.
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? links.length > 0
  const toggle = () => setChosen(!open)
  // Folded: beside the issue's fields there is room for what they're part of, not each one.
  const [showCommits, setShowCommits] = useState(false)
  const sorted = sortDevLinks(links)
  const commits = sorted.filter((l) => l.kind === 'commit')
  const hasPull = sorted.some((l) => l.kind === 'pull_request')
  const earlier = commits.length - MAX_COMMITS
  return (
    <Paper variant="outlined" data-development>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', pl: 1.5, pr: 0.5, minHeight: 44 }}>
        {/* The whole title opens it too; the button is what a keyboard reaches. */}
        <Box onClick={toggle} sx={{ flexGrow: 1, minWidth: 0, py: 1.25, cursor: 'pointer' }}>
          <Typography variant="subtitle2" component="h2" noWrap>Development</Typography>
        </Box>
        {!hasPull && <CopyKey issueKey={issue.key} />}
        <IconButton size="small" aria-label={open ? 'Hide development' : 'Show development'} aria-expanded={open} aria-controls={id} onClick={toggle}>
          {open ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
        </IconButton>
      </Stack>
      <Collapse in={open} id={id} unmountOnExit>
        <Stack spacing={1.25} sx={{ px: 1.5, pt: 0.5, pb: 1.5 }}>
          {sorted.filter((l) => l.kind !== 'commit').map((l) => <DevLinkRow key={l.id} link={l} />)}
          {commits.length > 0 && (
            <Button size="small" color="inherit" aria-expanded={showCommits} onClick={() => setShowCommits((o) => !o)}
              endIcon={showCommits ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ alignSelf: 'flex-start', color: 'text.secondary', ml: -0.5 }}>
              {commits.length} commit{commits.length === 1 ? '' : 's'}
            </Button>
          )}
          {showCommits && commits.slice(0, MAX_COMMITS).map((l) => <DevLinkRow key={l.id} link={l} />)}
          {showCommits && earlier > 0 && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              and {earlier} earlier commit{earlier === 1 ? '' : 's'}
            </Typography>
          )}
          {!hasPull && <LinkingHelp issueKey={issue.key} title={issue.title} />}
        </Stack>
      </Collapse>
    </Paper>
  )
}
