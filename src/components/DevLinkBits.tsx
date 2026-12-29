// What GitHub knows about an issue, in pieces: one pull request, branch or
// commit on a line, a card's pull request mark, and how to link one (the
// issue's key, to copy). Used by the issue, the board and the Development tab.
import { useEffect, useRef, useState } from 'react'
import { Box, Button, Chip, Link as MuiLink, Stack, Tooltip, Typography } from '@mui/material'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import CheckIcon from '@mui/icons-material/Check'
import CommitIcon from '@mui/icons-material/Commit'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import MergeIcon from '@mui/icons-material/Merge'
import { timeAgo } from '../lib/constants'
import type { DevLink, PullRequestState } from '../lib/types'

const PR_STATE: Record<PullRequestState, { label: string; color: 'success' | 'default' | 'secondary' | 'error'; icon: string }> = {
  open: { label: 'Open', color: 'success', icon: 'success.main' },
  draft: { label: 'Draft', color: 'default', icon: 'text.secondary' },
  merged: { label: 'Merged', color: 'secondary', icon: 'secondary.main' },
  closed: { label: 'Closed', color: 'error', icon: 'error.main' },
}

export function DevLinkRow({ link }: { link: DevLink }) {
  const icon =
    link.kind === 'pull_request' ? <MergeIcon fontSize="small" /> : link.kind === 'branch' ? <AccountTreeOutlinedIcon fontSize="small" /> : <CommitIcon fontSize="small" />
  const name = link.kind === 'pull_request' ? `#${link.ref}` : link.kind === 'commit' ? link.ref.slice(0, 7) : link.ref
  const what = link.kind === 'pull_request' ? 'Pull request' : link.kind === 'commit' ? 'Commit' : 'Branch'
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0 }} data-dev-link={link.kind}>
      <Box sx={{ color: 'text.secondary', display: 'flex' }} title={what}>{icon}</Box>
      <Box sx={{ minWidth: 0, flexGrow: 1 }}>
        <MuiLink href={link.url} target="_blank" rel="noopener noreferrer" underline="hover" color="inherit" noWrap
          title={link.kind === 'branch' ? name : link.title}
          aria-label={`${what} ${name}${link.kind === 'branch' ? '' : `: ${link.title}`}, opens GitHub`}
          sx={{ display: 'block', fontSize: 14, fontWeight: link.kind === 'pull_request' ? 500 : 400 }}>
          <Box component="span" sx={{ fontFamily: 'monospace', fontSize: 13, color: 'text.secondary', mr: 1 }}>{name}</Box>
          {link.kind !== 'branch' && link.title}
        </MuiLink>
        <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
          {link.repo}
          {link.author && ` · ${link.author}`}
          {` · ${timeAgo(link.happened_at)}`}
        </Typography>
      </Box>
      {link.kind === 'pull_request' && link.state && (
        <Chip size="small" label={PR_STATE[link.state].label} color={PR_STATE[link.state].color} variant={link.state === 'draft' ? 'outlined' : 'filled'} />
      )}
    </Stack>
  )
}

/** A card's pull request, as an icon in its state's colour. Nothing without one. */
export function PullMark({ pull, size = 16 }: { pull: DevLink | null | undefined; size?: number }) {
  if (!pull?.state) return null
  const says = `Pull request #${pull.ref}, ${PR_STATE[pull.state].label.toLowerCase()}: ${pull.title}`
  return (
    <Tooltip title={says}>
      <MergeIcon data-pull={pull.state} aria-label={says} aria-hidden={false} sx={{ fontSize: size, color: PR_STATE[pull.state].icon, flexShrink: 0 }} />
    </Tooltip>
  )
}

export function CopyKey({ issueKey }: { issueKey: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(issueKey)
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard can be refused; the key is in the examples beneath, to select.
    }
  }
  return (
    <Tooltip title={copied ? 'Copied' : 'Copy the key'}>
      <Button size="small" color="inherit" onClick={copy} aria-label={copied ? 'Copied' : `Copy ${issueKey}`}
        startIcon={copied ? <CheckIcon color="success" /> : <ContentCopyIcon />}
        sx={{ bgcolor: 'action.hover', color: 'text.secondary', borderRadius: 1.5, px: 1.25, py: 0.25, fontWeight: 500, whiteSpace: 'nowrap',
          '&:hover': { bgcolor: 'action.selected', color: 'text.primary' } }}>
        {issueKey}
      </Button>
    </Tooltip>
  )
}

/** Where the key goes for GitHub's work to show up here, with an example of each. */
export function LinkingHelp({ issueKey, title }: { issueKey: string; title: string }) {
  const examples = [['Branch', issueKey.toLowerCase()], ['PR title', `${issueKey} ${title}`]]
  return (
    <Box data-linking-help>
      <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mb: 0.75 }}>
        Put the key in the branch name or the pull request title and it links itself. Commit messages work too.
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', columnGap: 1, rowGap: 0.25, alignItems: 'baseline' }}>
        {examples.map(([where, example]) => [
          <Typography key={where} variant="caption" sx={{ color: 'text.secondary' }}>{where}</Typography>,
          <Typography key={`${where}-example`} variant="caption" noWrap title={example} sx={{ fontFamily: 'monospace' }}>{example}</Typography>,
        ])}
      </Box>
    </Box>
  )
}
