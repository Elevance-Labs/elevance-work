// One guide: its sections, with the boxes to copy from, images and links to
// other guides (or a dialog of the app) that open here rather than in a tab.
import { useMemo, type MouseEvent } from 'react'
import { Box, Link as MuiLink, Stack, Typography } from '@mui/material'
import { helpImage } from '../../help'
import { hideAppLinks, showAppLinks, type HelpBlock, type HelpGuide } from '../../lib/help'
import { richTextSx, sanitizeHtml } from '../../lib/richText'
// The API's own Markdown reader: pure, and it writes only what sanitizeHtml keeps.
import { markdownToHtml } from '../../../supabase/functions/api/markdown'
import Copyable from '../Copyable'

/** A dialog of the app that a guide can open. */
export type HelpAction = 'tokens' | 'feedback'

interface Links {
  onGuide: (to: string) => void
  onAction: (what: HelpAction) => void
}

function Words({ markdown, onGuide, onAction }: Links & { markdown: string }) {
  const html = useMemo(() => showAppLinks(sanitizeHtml(markdownToHtml(hideAppLinks(markdown)))), [markdown])
  function follow(e: MouseEvent) {
    const link = (e.target as Element).closest('a')
    const action = link?.getAttribute('data-help-open')
    const guide = link?.getAttribute('data-help-guide')
    if (action) {
      e.preventDefault()
      onAction(action as HelpAction)
    } else if (guide && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault()
      onGuide(guide)
    }
  }
  return <Box sx={richTextSx} onClick={follow} dangerouslySetInnerHTML={{ __html: html }} />
}

function Block({ block, ...links }: Links & { block: HelpBlock }) {
  if (block.kind === 'text') return <Words markdown={block.markdown} {...links} />
  if (block.kind === 'code') return <Copyable label={block.label} text={block.code} multiline={block.code.includes('\n')} />
  return (
    <Box component="img" src={helpImage(block.file)} alt={block.alt} width={block.width} height={block.height}
      sx={{ display: 'block', width: '100%', maxWidth: block.height > block.width ? 400 : 560, height: 'auto', border: 1, borderColor: 'divider', borderRadius: 1.5 }} />
  )
}

export default function GuideView({ guide, onGuide, onAction }: Links & { guide: HelpGuide }) {
  return (
    <Box component="article" data-guide={guide.slug} sx={{ maxWidth: 720 }}>
      <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>{guide.topic}</Typography>
      <Typography variant="h5" component="h2" sx={{ mb: 2 }}>{guide.title}</Typography>
      {guide.sections.map((s) => (
        <Box key={s.id || 'intro'} component="section" data-help-section={s.id} sx={{ mb: 3.5, scrollMarginTop: 16 }}>
          {s.heading && <Typography variant="h6" component="h3" sx={{ mb: 1 }}>{s.heading}</Typography>}
          <Stack spacing={1.5}>
            {s.blocks.map((b, i) => <Block key={i} block={b} onGuide={onGuide} onAction={onAction} />)}
          </Stack>
        </Box>
      ))}
      <Typography variant="body2" sx={{ pt: 2, borderTop: 1, borderColor: 'divider', color: 'text.secondary' }}>
        Something missing or unclear?{' '}
        <MuiLink component="button" type="button" variant="body2" onClick={() => onAction('feedback')} sx={{ verticalAlign: 'baseline' }}>Tell us</MuiLink>
      </Typography>
    </Box>
  )
}
