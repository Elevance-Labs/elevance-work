// Something to copy whole (a token, an address, a config): its text in a box, under a label and a Copy button.
import { useState } from 'react'
import { Box, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'

export default function Copyable({ label, text, multiline }: { label: string; text: string; multiline?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 0.5 }}>
        <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, flexGrow: 1 }}>{label}</Typography>
        <Tooltip title={copied ? 'Copied' : 'Copy'}>
          <IconButton size="small" aria-label={`Copy ${label.toLowerCase()}`}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text)
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              } catch {
                // Refused: it can still be selected and copied by hand.
              }
            }}>
            <ContentCopyIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
      <Box component="pre" data-copyable={label} sx={{ m: 0, p: 1, borderRadius: 1, bgcolor: 'background.muted', fontFamily: 'monospace',
        fontSize: 12.5, whiteSpace: multiline ? 'pre' : 'pre-wrap', overflowWrap: 'anywhere', overflowX: 'auto' }}>{text}</Box>
    </Box>
  )
}
